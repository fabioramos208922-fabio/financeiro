// Servidor MCP do Alívio (somente leitura). Roda no Supabase (Edge Function), publicada SEM "Verify JWT":
// quem autoriza é a chave de integração (alv_...), gerada em Configurações > Integrações no site.
//
// Endereço:  https://SEU-PROJETO.supabase.co/functions/v1/mcp
// Protocolo: MCP Streamable HTTP, sem sessão: cada POST traz uma mensagem JSON-RPC e recebe a resposta em JSON.
// Chave:     cabeçalho  Authorization: Bearer alv_...   (ou  X-Alivio-Chave: alv_...)
//
// Ferramentas e cálculos ficam em ferramentas.js e dominio.js (gerado de js/dominio pelo
// testes/gerar-mcp-dominio.js). Documentação: docs/INTEGRACAO-MCP.md.
import { createClient } from "npm:@supabase/supabase-js@2";
import { montarDados, tratarMensagem } from "./ferramentas.js";

const env = (k: string) => Deno.env.get(k) ?? "";
const banco = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const MAX_CORPO = 64 * 1024;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-alivio-chave, content-type, accept, mcp-protocol-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (corpo: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json", ...extra } });
const falhaRpc = (status: number, code: number, message: string) =>
  json({ jsonrpc: "2.0", id: null, error: { code, message } }, status);

function chaveDo(req: Request) {
  const auth = req.headers.get("authorization") || "";
  const m = auth.match(/^Bearer\s+(\S+)$/i);
  return (m ? m[1] : req.headers.get("x-alivio-chave") || "").trim();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return falhaRpc(405, -32000, "Use POST (MCP Streamable HTTP, sem SSE).");

  const chave = chaveDo(req);
  if (!/^alv_[0-9a-f]{48}$/.test(chave)) {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Chave de integração ausente ou inválida." } }, 401,
      { "WWW-Authenticate": 'Bearer realm="alivio-mcp"' });
  }

  const texto = await req.text();
  if (texto.length > MAX_CORPO) return falhaRpc(413, -32600, "Pedido grande demais.");
  let corpo: unknown;
  try { corpo = JSON.parse(texto); } catch { return falhaRpc(400, -32700, "JSON inválido."); }

  // Confere a chave e já traz os dados da conta (uma consulta só).
  const { data, error } = await banco.rpc("ler_dados_integracao", { chave });
  if (error) { console.error("ler_dados_integracao", error.message); return falhaRpc(503, -32002, "Banco indisponível. Tente de novo."); }
  if (!data || !data.length) {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Chave de integração inválida ou revogada." } }, 401,
      { "WWW-Authenticate": 'Bearer realm="alivio-mcp", error="invalid_token"' });
  }
  const dados = montarDados(data);
  const carregar = async () => dados;

  const lote = Array.isArray(corpo);
  const mensagens = lote ? corpo as unknown[] : [corpo];
  if (!mensagens.length || mensagens.length > 20) return falhaRpc(400, -32600, "Lote vazio ou grande demais.");
  const respostas = [];
  for (const m of mensagens) {
    try {
      const r = await tratarMensagem(m, carregar);
      if (r) respostas.push(r);
    } catch (e) {
      console.error("mcp", e instanceof Error ? e.message : e);
      respostas.push({ jsonrpc: "2.0", id: (m as { id?: unknown })?.id ?? null, error: { code: -32603, message: "Erro interno." } });
    }
  }
  if (!respostas.length) return new Response(null, { status: 202, headers: CORS });
  return json(lote ? respostas : respostas[0]);
});

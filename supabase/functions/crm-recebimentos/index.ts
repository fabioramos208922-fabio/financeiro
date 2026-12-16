// Liga o Alívio ao CRM Trilha Certa pelo MCP do CRM. Roda no Supabase (Edge Function). Só LÊ o CRM:
// quem lança os recebimentos é o site, depois que a pessoa confere.
//
// Cada conta do Alívio tem a sua conexão (tabela conexoes_crm; a chave fica no cofre). Precisa do
// supabase/integracao.sql já rodado. Não precisa de segredo novo.
//
// Chamada pelo site, com a pessoa logada:
//   { acao: "estado" }                    situação da conexão (nunca devolve a chave)
//   { acao: "conectar", url, chave }      testa no CRM e só então salva
//   { acao: "testar" }                    testa de novo
//   { acao: "desconectar" }               apaga a conexão e a chave
//   { acao: "listar", de, ate }           recebimentos do período
import { createClient } from "npm:@supabase/supabase-js@2";
import { buscarRecebimentos, erroChave, erroPeriodo, hojeBrasil, limparUrl } from "./regras.js";

const env = (k: string) => Deno.env.get(k) ?? "";
const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function banco(funcao: string, args: Record<string, unknown>) {
  const { data, error } = await admin.rpc(funcao, args);
  if (error) { console.error(funcao, error.message); throw new Error("o banco não respondeu. Tente de novo"); }
  return data;
}

async function atender(dono: string, corpo: Record<string, unknown>) {
  const conexao = async () => ((await banco("ler_conexao_crm", { dono })) || [])[0];
  const estado = (c: { url: string; final: string; conectado: string } | undefined) =>
    c ? { conectado: true, url: c.url, final: c.final, desde: c.conectado } : { conectado: false };
  // uma consulta mínima prova endereço, chave e a permissão "Ler dados" de uma vez
  const testar = (url: string, token: string) => buscarRecebimentos({ url, token, de: hojeBrasil(), ate: hojeBrasil(), limite: 1 });

  if (corpo.acao === "estado") return resposta(estado(await conexao()));
  if (corpo.acao === "conectar") {
    const url = limparUrl(corpo.url), chave = String(corpo.chave || "").trim();
    if (!url) return resposta({ erro: "Cole o endereço do servidor MCP do CRM, começando com https://." }, 400);
    const erro = erroChave(chave);
    if (erro) return resposta({ erro }, 400);
    await testar(url, chave);
    await banco("salvar_conexao_crm", { dono, endereco: url, chave });
    return resposta(estado(await conexao()));
  }
  if (corpo.acao === "desconectar") {
    await banco("apagar_conexao_crm", { dono });
    return resposta({ conectado: false });
  }
  if (corpo.acao !== "testar" && corpo.acao !== "listar") return resposta({ erro: "Pedido desconhecido." }, 400);

  const c = await conexao();
  if (!c) return resposta({ erro: "Conecte o CRM em Configurações primeiro." }, 409);
  if (corpo.acao === "testar") { await testar(c.url, c.chave); return resposta(estado(c)); }
  const erro = erroPeriodo(corpo.de, corpo.ate);
  if (erro) return resposta({ erro }, 400);
  return resposta(await buscarRecebimentos({ url: c.url, token: c.chave, de: corpo.de, ate: corpo.ate }));
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return resposta({ erro: "Use POST." }, 405);
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data } = await admin.auth.getUser(token);
  if (!data?.user) return resposta({ erro: "Entre na sua conta." }, 401);
  try {
    return await atender(data.user.id, (await req.json().catch(() => null)) || {});
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("crm-recebimentos", msg);
    return resposta({ erro: "Não deu certo: " + msg + "." }, 502);
  }
});

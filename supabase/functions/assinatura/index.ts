// Assinatura do Ankorix no Mercado Pago. Roda no Supabase (Edge Function), publicada SEM
// "Verify JWT" (o aviso do Mercado Pago não manda login; a função confere quem é quem).
//
// Dois jeitos de chamar:
// 1. Pelo site, com a pessoa logada:
//    { "plano": "mensal" | "anual" } cria a assinatura (7 dias grátis na primeira vez:
//    o cartão é cadastrado agora e a primeira cobrança fica para o 8º dia) e devolve { url };
//    { "acao": "cancelar" } cancela no Mercado Pago (acesso vale até o fim do que já pagou).
// 2. Pelo Mercado Pago (Webhooks > "Planos e assinaturas"), no endereço
//    https://SEU-PROJETO.supabase.co/functions/v1/assinatura?origem=mp
//    lê a assinatura no Mercado Pago e libera ou marca como cancelada.
//
// Segredos (Edge Functions > Secrets):
//   MP_ACCESS_TOKEN     Access Token de produção do Mercado Pago (Suas integrações > Credenciais)
//   MP_WEBHOOK_SECRET   chave secreta dos Webhooks (opcional, mas recomendado)
//   SITE_URL            endereço do site (padrão: o do GitHub Pages)
import { createClient } from "npm:@supabase/supabase-js@2";
import { avisoAutentico, mudancaDaAssinatura, pedidoAssinatura } from "./regras.js";

const env = (k: string, padrao = "") => Deno.env.get(k) ?? padrao;
const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const SITE = () => env("SITE_URL", "https://fabioramos208922-fabio.github.io/financeiro/");

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function mp(caminho: string, init: RequestInit = {}) {
  const r = await fetch("https://api.mercadopago.com" + caminho, {
    ...init,
    headers: { Authorization: `Bearer ${env("MP_ACCESS_TOKEN")}`, "Content-Type": "application/json" },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || `Mercado Pago respondeu ${r.status}`);
  return j;
}

/* ---------- aviso do Mercado Pago ---------- */
async function aviso(req: Request, url: URL) {
  const corpo = await req.json().catch(() => ({}));
  const tipo = corpo.type || url.searchParams.get("type") || url.searchParams.get("topic") || "";
  const id = String((corpo.data && corpo.data.id) || url.searchParams.get("data.id") || url.searchParams.get("id") || "");
  if (!id) return resposta({ ignorado: true });
  const segredo = env("MP_WEBHOOK_SECRET");
  if (segredo && !(await avisoAutentico(req.headers.get("x-signature"), req.headers.get("x-request-id"), id, segredo))) {
    return resposta({ erro: "aviso sem assinatura válida" }, 401);
  }
  let preId = "";
  if (tipo.includes("authorized_payment")) preId = (await mp(`/authorized_payments/${id}`)).preapproval_id || "";
  else if (tipo.includes("preapproval")) preId = id;
  if (!preId) return resposta({ ignorado: true });
  // Sempre lê do Mercado Pago com o nosso token: um aviso falso não libera ninguém.
  const m = mudancaDaAssinatura(await mp(`/preapproval/${preId}`));
  if (m) {
    const { user_id, ...resto } = m;
    const { error } = await admin.from("assinaturas").update(resto).eq("user_id", user_id);
    if (error) throw new Error(error.message);
  }
  return resposta({ ok: true });
}

/* ---------- pessoa logada pede o link de pagamento ---------- */
async function assinar(req: Request) {
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: { user } } = await admin.auth.getUser(jwt);
  if (!user) return resposta({ erro: "Entre na sua conta para assinar." }, 401);
  if (!env("MP_ACCESS_TOKEN")) return resposta({ erro: "O pagamento ainda não foi configurado. Fale com o suporte." }, 503);
  const { plano, acao } = await req.json().catch(() => ({}));
  const { data: a } = await admin.from("assinaturas").select("status, pago_ate, teste_usado, mp_assinatura").eq("user_id", user.id).maybeSingle();
  const emDia = a && a.status === "ativa" && a.pago_ate && Date.parse(a.pago_ate) > Date.now();

  // Cancelar: o Mercado Pago para de cobrar; o acesso vale até o fim do que já foi pago (ou do teste).
  if (acao === "cancelar") {
    if (!a || !a.mp_assinatura || a.status !== "ativa") return resposta({ erro: "Não há assinatura ativa para cancelar." }, 400);
    await mp(`/preapproval/${encodeURIComponent(a.mp_assinatura)}`, { method: "PUT", body: JSON.stringify({ status: "cancelled" }) });
    await admin.from("assinaturas").update({ status: "cancelada", atualizado: new Date().toISOString() }).eq("user_id", user.id);
    return resposta({ ok: true });
  }

  if (emDia) return resposta({ erro: "Sua assinatura já está ativa. Para trocar de plano, cancele a atual primeiro." }, 409);
  const voltar = SITE() + "?assinatura=ok";
  // 7 dias grátis só na primeira vez; quem já usou o teste é cobrado na hora
  const pre = await mp("/preapproval", { method: "POST", body: JSON.stringify(pedidoAssinatura(plano, user, voltar, !(a && a.teste_usado))) });
  await admin.from("assinaturas").update({ mp_assinatura: String(pre.id), atualizado: new Date().toISOString() }).eq("user_id", user.id);
  return resposta({ url: pre.init_point });
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return resposta("ok");
  const url = new URL(req.url);
  try {
    return url.searchParams.get("origem") === "mp" ? await aviso(req, url) : await assinar(req);
  } catch (e) {
    return resposta({ erro: (e as Error).message || "erro" }, 500);
  }
});

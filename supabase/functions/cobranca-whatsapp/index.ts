// Cobrança automática no WhatsApp. Roda no Supabase (Edge Function).
//
// Dois jeitos de chamar:
// 1. Pela rotina diária (pg_cron, ver supabase/cobranca.sql), com o cabeçalho x-cron-secret:
//    passa por todo mundo que ligou a cobrança e envia as mensagens do dia.
// 2. Pelo site, com a pessoa logada: { "acao": "teste", "tel": "(75) 99999-0000" }
//    manda uma mensagem de teste para esse número.
//
// Só os e-mails em COBRANCA_EMAILS podem usar: as mensagens saem do número (e da conta paga)
// de quem configurou o WhatsApp, então ninguém mais deve conseguir disparar.
//
// Segredos (supabase secrets set ...):
//   CRON_SECRET          senha que a rotina diária manda no cabeçalho
//   COBRANCA_EMAILS      e-mails liberados, separados por vírgula
//   WHATSAPP_PROVEDOR    "zapi" (padrão) ou "meta"
//   Z-API:  ZAPI_INSTANCIA, ZAPI_TOKEN, ZAPI_CLIENT_TOKEN
//   Meta:   META_TOKEN, META_TELEFONE_ID, META_MODELO (padrão "cobranca"), META_IDIOMA (padrão "pt_BR")
import { createClient } from "npm:@supabase/supabase-js@2";
import { escolherCobrancas, hojeBrasil, partesModelo, telefoneWhats, textoCobranca } from "./regras.js";

const env = (k: string, padrao = "") => Deno.env.get(k) ?? padrao;
const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const liberados = () => env("COBRANCA_EMAILS").split(",").map(e => e.trim().toLowerCase()).filter(Boolean);
const espera = (ms: number) => new Promise(ok => setTimeout(ok, ms));

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });

/* ---------- envio ---------- */
async function enviar(tel: string, texto: string, partes: string[]) {
  const provedor = env("WHATSAPP_PROVEDOR", "zapi");
  let r: Response;
  if (provedor === "meta") {
    r = await fetch(`https://graph.facebook.com/v21.0/${env("META_TELEFONE_ID")}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env("META_TOKEN")}` },
      body: JSON.stringify({
        messaging_product: "whatsapp", to: tel, type: "template",
        template: {
          name: env("META_MODELO", "cobranca"), language: { code: env("META_IDIOMA", "pt_BR") },
          components: [{ type: "body", parameters: partes.map(text => ({ type: "text", text })) }],
        },
      }),
    });
  } else {
    r = await fetch(`https://api.z-api.io/instances/${env("ZAPI_INSTANCIA")}/token/${env("ZAPI_TOKEN")}/send-text`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Client-Token": env("ZAPI_CLIENT_TOKEN") },
      body: JSON.stringify({ phone: tel, message: texto }),
    });
  }
  if (!r.ok) throw new Error(`${provedor} respondeu ${r.status}: ${(await r.text()).slice(0, 300)}`);
}

/* ---------- dados de uma pessoa ---------- */
async function itensDe(userId: string) {
  const { data, error } = await admin.from("documentos").select("dados").eq("user_id", userId).like("id", "m-%");
  if (error) throw error;
  return (data || []).flatMap(d => (d.dados && d.dados.itens) || []);
}

async function emailDe(userId: string) {
  const { data } = await admin.auth.admin.getUserById(userId);
  return (data?.user?.email || "").toLowerCase();
}

/* ---------- rotina diária ---------- */
async function rodarDia() {
  const hoje = hojeBrasil(), lista = liberados();
  const { data: pessoas, error } = await admin.from("documentos").select("user_id,dados")
    .eq("id", "cfg").eq("dados->cobrancaAuto->>ligado", "true");
  if (error) throw error;
  const resumo = { hoje, pessoas: 0, enviadas: 0, erros: 0, puladas: 0 };

  for (const p of pessoas || []) {
    if (!lista.includes(await emailDe(p.user_id))) continue;
    resumo.pessoas++;
    const cfg = p.dados, config = cfg.cobrancaAuto;
    const cobrancas = escolherCobrancas(await itensDe(p.user_id), cfg.contatos, config, hoje);

    for (const cob of cobrancas) {
      // Marca antes de enviar: se a rotina rodar duas vezes no mesmo dia, ninguém recebe repetido.
      const { data: reg, error: dup } = await admin.from("cobrancas_enviadas").insert({
        user_id: p.user_id, contato_id: cob.contato.id, contato_nome: cob.contato.nome, telefone: cob.tel,
        dia: hoje, motivo: cob.motivo, total: cob.total, status: "enviando",
      }).select("id").single();
      if (dup) { resumo.puladas++; continue; }

      try {
        await enviar(cob.tel, textoCobranca(cob, cfg.nome, config, hoje), partesModelo(cob, cfg.nome, config, hoje));
        await admin.from("cobrancas_enviadas").update({ status: "enviada" }).eq("id", reg.id);
        resumo.enviadas++;
      } catch (e) {
        await admin.from("cobrancas_enviadas").update({ status: "erro", erro: String(e).slice(0, 500) }).eq("id", reg.id);
        resumo.erros++;
      }
      await espera(1500); // devagar, para o WhatsApp não achar que é spam
    }
  }
  return resumo;
}

/* ---------- teste pelo site ---------- */
async function teste(req: Request, corpo: { tel?: string }) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data } = await admin.auth.getUser(token);
  const email = (data?.user?.email || "").toLowerCase();
  if (!data?.user) return resposta({ erro: "Entre na sua conta para testar." }, 401);
  if (!liberados().includes(email)) return resposta({ erro: "Este e-mail não está liberado para a cobrança automática (COBRANCA_EMAILS)." }, 403);
  const tel = telefoneWhats(corpo.tel);
  if (!tel) return resposta({ erro: "Telefone com DDD, por exemplo (75) 99999-0000." }, 400);

  const { data: doc } = await admin.from("documentos").select("dados").eq("user_id", data.user.id).eq("id", "cfg").maybeSingle();
  const cfg = doc?.dados || {}, hoje = hojeBrasil();
  const cob = {
    contato: { id: "teste", nome: "Teste" }, tel, motivo: "hoje", total: 10,
    abertos: [{ desc: "Mensagem de teste do Caixa Certo", valor: 10, data: hoje }],
  };
  try {
    await enviar(tel, textoCobranca(cob, cfg.nome, cfg.cobrancaAuto, hoje), partesModelo(cob, cfg.nome, cfg.cobrancaAuto, hoje));
    return resposta({ ok: true });
  } catch (e) {
    return resposta({ erro: String(e) }, 502);
  }
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return resposta({ erro: "Use POST." }, 405);
  try {
    const segredo = env("CRON_SECRET");
    if (segredo && req.headers.get("x-cron-secret") === segredo) return resposta(await rodarDia());
    const corpo = await req.json().catch(() => ({}));
    if (corpo.acao === "teste") return await teste(req, corpo);
    return resposta({ erro: "Não autorizado." }, 401);
  } catch (e) {
    console.error(e);
    return resposta({ erro: String(e) }, 500);
  }
});

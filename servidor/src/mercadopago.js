/* Assinatura do Ankorix no Mercado Pago (mesmas regras de supabase/functions/assinatura/regras.js,
   agora por empresa). Os preços também aparecem no site (js/dominio/assinatura.js); um teste confere. */
const crypto = require("node:crypto");

const PLANOS = {
  mensal: { nome: "Ankorix mensal", valor: 39.9, meses: 1 },
  anual: { nome: "Ankorix anual", valor: 399, meses: 12 },
};
/* Dias a mais depois da próxima cobrança, para o atraso do cartão não bloquear ninguém. */
const TOLERANCIA_DIAS = 3;
const DIA = 86400000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* Corpo do POST /preapproval: assinatura pendente que a pessoa termina de pagar no link (init_point). */
function pedidoAssinatura(plano, empresaId, email, voltarPara) {
  const p = PLANOS[plano];
  if (!p) throw new Error("Plano inválido.");
  if (!UUID.test(empresaId || "") || !email) throw new Error("Conta sem e-mail.");
  return {
    reason: p.nome,
    external_reference: `${empresaId}|${plano}`,
    payer_email: email,
    back_url: voltarPara,
    auto_recurring: { frequency: p.meses, frequency_type: "months", transaction_amount: p.valor, currency_id: "BRL" },
    status: "pending",
  };
}

/* "uuid|plano" de volta; null se não for nosso. */
function lerReferencia(ref) {
  const [empresa_id, plano] = String(ref || "").split("|");
  return UUID.test(empresa_id || "") && PLANOS[plano] ? { empresa_id, plano } : null;
}

/* Assinatura lida do Mercado Pago (GET /preapproval/:id) -> o que muda na tabela assinaturas.
   null quando não muda nada (ainda pendente, ou não é do Ankorix). */
function mudancaDaAssinatura(pre, agora = new Date()) {
  const ref = pre && lerReferencia(pre.external_reference);
  if (!ref) return null;
  const base = { empresa_id: ref.empresa_id, plano: ref.plano, mp_assinatura: String(pre.id) };
  if (pre.status === "authorized") {
    const prox = Date.parse(pre.next_payment_date || "");
    const fim = Number.isFinite(prox) && prox > agora.getTime() ? prox : agora.getTime() + PLANOS[ref.plano].meses * 31 * DIA;
    return { ...base, status: "ativa", pago_ate: new Date(fim + TOLERANCIA_DIAS * DIA).toISOString() };
  }
  // cancelada ou pausada: continua com acesso até o fim do que já pagou (pago_ate não muda)
  if (pre.status === "cancelled" || pre.status === "paused") return { ...base, status: "cancelada" };
  return null;
}

/* Confere o cabeçalho x-signature do aviso (HMAC SHA-256 com a chave secreta do webhook). */
function avisoAutentico(xSignature, xRequestId, dataId, segredo) {
  const partes = Object.fromEntries(String(xSignature || "").split(",").map(p => p.split("=").map(s => s.trim())));
  if (!partes.ts || !partes.v1 || !segredo) return false;
  const texto = `id:${String(dataId || "").toLowerCase()};request-id:${xRequestId || ""};ts:${partes.ts};`;
  const esperado = crypto.createHmac("sha256", segredo).update(texto).digest("hex");
  const a = Buffer.from(esperado), b = Buffer.from(String(partes.v1));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* Chamadas à API do Mercado Pago com o Access Token do servidor. */
function clienteMercadoPago(token = process.env.MP_ACCESS_TOKEN, buscar = fetch) {
  return {
    configurado: Boolean(token),
    async chamar(caminho, init = {}) {
      const r = await buscar("https://api.mercadopago.com" + caminho, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(15000),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.message || `Mercado Pago respondeu ${r.status}`), { status: r.status });
      return j;
    },
  };
}

module.exports = { PLANOS, TOLERANCIA_DIAS, pedidoAssinatura, lerReferencia, mudancaDaAssinatura, avisoAutentico, clienteMercadoPago };

/* Regras da assinatura do Ankorix no Mercado Pago. Funções puras, usadas pela
   Edge Function (index.ts) e pelos testes (testes/testes.js).
   Os preços também aparecem no site (js/dominio/assinatura.js); um teste confere que batem. */

export const PLANOS = {
  mensal: { nome: "Ankorix mensal", valor: 39.9, meses: 1 },
  anual: { nome: "Ankorix anual", valor: 399, meses: 12 },
};
/* Dias a mais depois da data da próxima cobrança, para o atraso do cartão não bloquear ninguém. */
export const TOLERANCIA_DIAS = 3;
const DIA = 86400000;

/* Corpo do POST /preapproval: assinatura pendente que a pessoa termina de pagar no link (init_point). */
export function pedidoAssinatura(plano, usuario, voltarPara) {
  const p = PLANOS[plano];
  if (!p) throw new Error("Plano inválido.");
  if (!usuario || !usuario.id || !usuario.email) throw new Error("Conta sem e-mail.");
  return {
    reason: p.nome,
    external_reference: `${usuario.id}|${plano}`,
    payer_email: usuario.email,
    back_url: voltarPara,
    auto_recurring: { frequency: p.meses, frequency_type: "months", transaction_amount: p.valor, currency_id: "BRL" },
    status: "pending",
  };
}

/* "uuid|plano" de volta; null se não for nosso. */
export function lerReferencia(ref) {
  const [user_id, plano] = String(ref || "").split("|");
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user_id || "") && PLANOS[plano] ? { user_id, plano } : null;
}

/* Assinatura lida do Mercado Pago (GET /preapproval/:id) -> o que muda na tabela assinaturas.
   null quando não muda nada (ainda pendente, ou não é do Ankorix). */
export function mudancaDaAssinatura(pre, agora = new Date()) {
  const ref = pre && lerReferencia(pre.external_reference);
  if (!ref) return null;
  const base = { user_id: ref.user_id, plano: ref.plano, mp_assinatura: String(pre.id), atualizado: agora.toISOString() };
  if (pre.status === "authorized") {
    const prox = Date.parse(pre.next_payment_date || "");
    const fim = Number.isFinite(prox) && prox > agora.getTime() ? prox : agora.getTime() + PLANOS[ref.plano].meses * 31 * DIA;
    return { ...base, status: "ativa", pago_ate: new Date(fim + TOLERANCIA_DIAS * DIA).toISOString() };
  }
  // cancelada ou pausada: continua com acesso até o fim do que já pagou (pago_ate não muda)
  if (pre.status === "cancelled" || pre.status === "paused") return { ...base, status: "cancelada" };
  return null;
}

/* Confere o cabeçalho x-signature do aviso do Mercado Pago (HMAC SHA-256 com a chave secreta do webhook). */
export async function avisoAutentico(xSignature, xRequestId, dataId, segredo) {
  const partes = Object.fromEntries(String(xSignature || "").split(",").map(p => p.split("=").map(s => s.trim())));
  if (!partes.ts || !partes.v1) return false;
  const texto = `id:${String(dataId || "").toLowerCase()};request-id:${xRequestId || ""};ts:${partes.ts};`;
  const chave = await crypto.subtle.importKey("raw", new TextEncoder().encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const assinado = new Uint8Array(await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(texto)));
  const hex = [...assinado].map(b => b.toString(16).padStart(2, "0")).join("");
  return hex === partes.v1;
}

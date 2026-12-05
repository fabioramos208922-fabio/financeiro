/* Regras da assinatura do Ankorix no Mercado Pago. Funções puras, usadas pela
   Edge Function (index.ts) e pelos testes (testes/testes.js).
   Os preços também aparecem no site (js/dominio/assinatura.js); um teste confere que batem.

   Como funciona o teste grátis: a pessoa escolhe o plano e cadastra o cartão no Mercado Pago
   logo ao criar a conta. A primeira cobrança fica marcada para daqui a 7 dias (start_date).
   Se cancelar antes, não paga nada; se não cancelar, o Mercado Pago cobra sozinho. */

export const PLANOS = {
  mensal: { nome: "Ankorix mensal", valor: 39.9, meses: 1 },
  anual: { nome: "Ankorix anual", valor: 399, meses: 12 },
};
export const DIAS_TESTE = 7;
/* Dias a mais depois da data da próxima cobrança, para o atraso do cartão não bloquear ninguém. */
export const TOLERANCIA_DIAS = 3;
const DIA = 86400000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* Corpo do POST /preapproval: assinatura pendente que a pessoa termina no link (init_point).
   comTeste: primeira cobrança só depois de 7 dias. Quem já usou o teste é cobrado na hora. */
export function pedidoAssinatura(plano, usuario, voltarPara, comTeste = true, agora = new Date()) {
  const p = PLANOS[plano];
  if (!p) throw new Error("Plano inválido.");
  if (!usuario || !usuario.id || !usuario.email) throw new Error("Conta sem e-mail.");
  const auto_recurring = { frequency: p.meses, frequency_type: "months", transaction_amount: p.valor, currency_id: "BRL" };
  if (comTeste) auto_recurring.start_date = new Date(agora.getTime() + DIAS_TESTE * DIA).toISOString();
  return {
    reason: comTeste ? `${p.nome} (7 dias grátis)` : p.nome,
    external_reference: `${usuario.id}|${plano}${comTeste ? "|t" : ""}`,
    payer_email: usuario.email,
    back_url: voltarPara,
    auto_recurring,
    status: "pending",
  };
}

/* "uuid|plano" ou "uuid|plano|t" (com teste grátis) de volta; null se não for nosso. */
export function lerReferencia(ref) {
  const [user_id, plano, t] = String(ref || "").split("|");
  return UUID.test(user_id || "") && PLANOS[plano] ? { user_id, plano, teste: t === "t" } : null;
}

/* Assinatura lida do Mercado Pago (GET /preapproval/:id) -> o que muda na tabela assinaturas.
   null quando não muda nada (ainda pendente, ou não é do Ankorix). */
export function mudancaDaAssinatura(pre, agora = new Date()) {
  const ref = pre && lerReferencia(pre.external_reference);
  if (!ref) return null;
  const base = { user_id: ref.user_id, plano: ref.plano, mp_assinatura: String(pre.id), atualizado: agora.toISOString() };
  if (pre.status === "authorized") {
    const prox = Date.parse(pre.next_payment_date || (pre.auto_recurring && pre.auto_recurring.start_date) || "");
    const fim = Number.isFinite(prox) && prox > agora.getTime() ? prox : agora.getTime() + PLANOS[ref.plano].meses * 31 * DIA;
    const m = { ...base, status: "ativa", teste_usado: true, pago_ate: new Date(fim + TOLERANCIA_DIAS * DIA).toISOString() };
    const cobradas = (pre.summarized && pre.summarized.charged_quantity) || 0;
    // ainda sem cobrança no plano com teste: o teste vai até a primeira cobrança; senão o teste já acabou
    m.teste_ate = ref.teste && !cobradas && Number.isFinite(prox) ? new Date(prox).toISOString() : agora.toISOString();
    return m;
  }
  // cancelada ou pausada: continua com acesso até o fim do que já pagou (ou do teste) — pago_ate não muda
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

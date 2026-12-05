/* E-mails do Ankorix (confirmar conta, senha nova, convite).
   EMAIL_MODO=resend manda pela API do Resend (RESEND_API_KEY, EMAIL_REMETENTE).
   EMAIL_MODO=teste (padrão fora de produção) só guarda na memória e mostra o link no log. */
const { log } = require("./log");

const enviados = [];   // modo teste: os testes leem daqui

const MODELOS = {
  confirmar: (link) => ({
    assunto: "Confirme sua conta no Ankorix",
    texto: `Olá!\n\nPara ativar sua conta no Ankorix, abra este link:\n${link}\n\nO link vale por 3 dias. Se não foi você, ignore este e-mail.`,
  }),
  senha: (link) => ({
    assunto: "Senha nova do Ankorix",
    texto: `Olá!\n\nPara criar uma senha nova, abra este link:\n${link}\n\nO link vale por 1 hora. Se não foi você, ignore este e-mail: sua senha continua a mesma.`,
  }),
  convite: (link, empresa) => ({
    assunto: `Convite para o caixa de ${empresa} no Ankorix`,
    texto: `Olá!\n\nVocê foi convidado para usar o caixa de ${empresa} no Ankorix.\nCrie sua senha neste link:\n${link}\n\nO link vale por 7 dias.`,
  }),
};

const escapar = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function criarEmail({ modo = process.env.EMAIL_MODO || (process.env.NODE_ENV === "production" ? "resend" : "teste"), buscar = fetch } = {}) {
  async function enviar(para, tipo, link, extra) {
    const { assunto, texto } = MODELOS[tipo](link, extra);
    if (modo === "teste") {
      enviados.push({ para, tipo, link, assunto });
      log("info", "email_teste", { tipo, link });
      return;
    }
    if (modo !== "resend") throw new Error("EMAIL_MODO inválido");
    const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5">${escapar(texto).replace(/\n/g, "<br>")}</div>`;
    const r = await buscar("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.EMAIL_REMETENTE, to: [para], subject: assunto, text: texto, html }),
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`Envio de e-mail falhou (${r.status})`);
  }
  return { enviar, enviados };
}

module.exports = { criarEmail, enviados };

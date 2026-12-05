/* Proteções do servidor, iguais às do CRM Torrinha (backend/src/middlewares/security.js):
   cabeçalhos de segurança, limite de tentativas de login por IP, bloqueio progressivo por conta,
   limite geral de requisições e limpeza de segredos nos logs. */
const crypto = require("node:crypto");

const JANELA_MS = 15 * 60 * 1000;
const MAX_TENTATIVAS_IP = 10;      // logins por IP a cada 15 minutos
const MAX_FALHAS_CONTA = 5;        // senhas erradas na mesma conta antes de travar
const MAX_CHAVES = 50000;
const MAX_SONDAGENS = 8;

/* Sob ataque com milhares de IPs o mapa enche: abre espaço com custo fixo, sem varrer tudo. */
function abrirEspaco(mapa, agora = Date.now(), janela = JANELA_MS) {
  if (mapa.size < MAX_CHAVES) return;
  let n = 0;
  for (const [chave, e] of mapa) {
    if (agora - e.inicio > janela) { mapa.delete(chave); return; }
    if (++n >= MAX_SONDAGENS) break;
  }
  const maisAntiga = mapa.keys().next();
  if (!maisAntiga.done) mapa.delete(maisAntiga.value);
}

function contadorPorJanela(janela, maximo) {
  const mapa = new Map();
  const conferir = (chave, agora = Date.now()) => {
    const atual = mapa.get(chave);
    if (!atual || agora - atual.inicio > janela) {
      if (atual) mapa.delete(chave); else abrirEspaco(mapa, agora, janela);
      mapa.set(chave, { inicio: agora, n: 1 });
      return true;
    }
    if (atual.n >= maximo) return false;
    atual.n += 1;
    return true;
  };
  return { conferir, limpar: () => mapa.clear() };
}

const loginPorIp = contadorPorJanela(JANELA_MS, MAX_TENTATIVAS_IP);
const geralPorIp = contadorPorJanela(60 * 1000, 240);
const emailPorIp = contadorPorJanela(JANELA_MS, 5);       // cadastro / esqueci a senha
const avisoPorIp = contadorPorJanela(60 * 1000, 60);      // webhook do Mercado Pago
const linkPorIp = contadorPorJanela(JANELA_MS, 20);       // abrir link de confirmação / senha nova

/* Bloqueio por conta: só senha recusada conta. A chave é o e-mail digitado, exista ou não,
   para não revelar quais contas existem. Atraso progressivo até 30 segundos. */
const falhas = new Map();
const chaveConta = email => String(email || "").trim().toLowerCase();
const atrasoMs = n => Math.min(30000, 250 * 2 ** Math.min(n - 1, 7));
const vencida = (e, agora) => agora >= Math.max(e.inicio + JANELA_MS, e.travadaAte);

function contaTravada(email, agora = Date.now()) {
  const e = falhas.get(chaveConta(email));
  if (!e) return { travada: false, esperaMs: 0 };
  if (vencida(e, agora)) { falhas.delete(chaveConta(email)); return { travada: false, esperaMs: 0 }; }
  return agora < e.travadaAte ? { travada: true, esperaMs: e.travadaAte - agora } : { travada: false, esperaMs: 0 };
}

function registrarFalha(email, agora = Date.now()) {
  for (const [k, e] of falhas) if (vencida(e, agora)) falhas.delete(k);
  const k = chaveConta(email);
  const e = falhas.get(k) || (abrirEspaco(falhas, agora), { n: 0, inicio: agora, travadaAte: 0 });
  e.n += 1;
  if (e.n >= MAX_FALHAS_CONTA) e.travadaAte = agora + atrasoMs(e.n);
  falhas.set(k, e);
  return e.n;
}
const limparFalhas = email => falhas.delete(chaveConta(email));

function cabecalhosSeguranca(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Cache-Control", "no-store");
}

/* IP real atrás do Caddy (TRUST_PROXY=true): pega o endereço que o proxy acrescentou. */
function ipDoCliente(req) {
  const socket = req.socket?.remoteAddress || "desconhecido";
  if (process.env.TRUST_PROXY !== "true") return socket;
  const saltos = Number(process.env.TRUST_PROXY_HOPS || 1);
  const lista = String(req.headers["x-forwarded-for"] || "").split(",").map(s => s.trim()).filter(Boolean);
  return lista[Math.max(0, lista.length - saltos)] || socket;
}

const hash = token => crypto.createHash("sha256").update(String(token)).digest("hex");
const tokenAleatorio = (bytes = 32) => crypto.randomBytes(bytes).toString("hex");
function iguais(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function semSegredos(v) {
  if (Array.isArray(v)) return v.map(semSegredos);
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) =>
    /token|secret|segredo|senha|password|authorization|cookie|api[-_]?key/i.test(k) ? [k, "******"] : [k, semSegredos(x)]));
}

function zerarLimites() { loginPorIp.limpar(); geralPorIp.limpar(); emailPorIp.limpar(); avisoPorIp.limpar(); linkPorIp.limpar(); falhas.clear(); }

module.exports = {
  MAX_FALHAS_CONTA, loginPorIp, geralPorIp, emailPorIp, avisoPorIp, linkPorIp,
  contaTravada, registrarFalha, limparFalhas, cabecalhosSeguranca, ipDoCliente,
  hash, tokenAleatorio, iguais, semSegredos, zerarLimites,
};

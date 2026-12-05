/* Sobe o servidor contra um banco de teste zerado e dá um "navegador" que guarda cookies.
   Banco: TEST_DATABASE_URL (padrão: Postgres local da porta 5440, banco ankorix_teste). */
const http = require("node:http");
process.env.LOG_SILENCIOSO = "1";
process.env.SITE_URL = "http://localhost:3100/";
const { criarBanco } = require("../src/banco");
const { criarApp } = require("../src/app");
const { enviados } = require("../src/email");
const seg = require("../src/seguranca");

const URL_TESTE = process.env.TEST_DATABASE_URL || "postgresql://ankorix@127.0.0.1:5440/ankorix_teste";

async function subir(opcoes = {}) {
  const banco = criarBanco(URL_TESTE);
  await banco.q("drop schema public cascade; create schema public;");
  await banco.migrar();
  seg.zerarLimites();
  enviados.length = 0;
  const srv = http.createServer(criarApp({ banco, ...opcoes }));
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const parar = async () => { await new Promise(r => srv.close(r)); await banco.fechar(); };
  return { banco, base, parar, enviados };
}

/* Cliente com cookies e CSRF, como o navegador faria. */
function navegador(base) {
  const cookies = {};
  let csrf = null;
  async function chamar(metodo, caminho, corpo, extra = {}) {
    const cab = { "Content-Type": "application/json", ...extra };
    const c = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ");
    if (c) cab.Cookie = c;
    if (csrf && metodo !== "GET" && !("X-CSRF-Token" in extra)) cab["X-CSRF-Token"] = csrf;
    const r = await fetch(base + caminho, { method: metodo, headers: cab, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    for (const s of r.headers.getSetCookie()) {
      const [par] = s.split(";");
      const [k, v] = par.split("=");
      if (/Max-Age=0/.test(s)) delete cookies[k]; else cookies[k] = v;
    }
    const j = await r.json().catch(() => null);
    if (j && j.csrf) csrf = j.csrf;
    return { status: r.status, corpo: j, cabecalhos: r.headers };
  }
  return { chamar, cookies, get csrf() { return csrf; }, set csrf(v) { csrf = v; } };
}

/* Cria a conta, confirma pelo link do e-mail e entra. comCartao: simula o cartão já cadastrado
   no Mercado Pago (7 dias grátis), que é o que libera gravar. */
async function contaPronta(ctx, email = "dono@empresa.com", senha = "senha-forte-1", empresa = "Padaria", comCartao = true) {
  const nav = navegador(ctx.base);
  await nav.chamar("POST", "/api/auth/cadastro", { email, senha, empresa, termos: "2026-12-04" });
  const link = [...ctx.enviados].reverse().find(e => e.para === email && e.tipo === "confirmar").link;
  await nav.chamar("POST", "/api/auth/confirmar", { token: new URL(link).searchParams.get("confirmar") });
  const r = await nav.chamar("POST", "/api/auth/login", { email, senha });
  if (r.status !== 200) throw new Error("login falhou: " + JSON.stringify(r.corpo));
  if (comCartao) await ctx.banco.q(`update assinaturas set status = 'ativa', teste_usado = true, teste_ate = now() + interval '7 days',
    pago_ate = now() + interval '10 days' where empresa_id = (select empresa_id from usuarios where email = $1)`, [email]);
  return nav;
}

module.exports = { subir, navegador, contaPronta };

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { subir, navegador, contaPronta } = require("./ajuda");
const { MAX_FALHAS_CONTA } = require("../src/seguranca");
const mpRegras = require("../src/mercadopago");

let ctx;
test.beforeEach(async () => { ctx = await subir(); });
test.afterEach(async () => { await ctx.parar(); });

test("cadastro: só entra depois de confirmar o e-mail; senha guardada com bcrypt", async () => {
  const nav = navegador(ctx.base);
  let r = await nav.chamar("POST", "/api/auth/cadastro", { email: "Ana@Loja.com", senha: "senha-forte-1", empresa: "Loja da Ana", plano: "anual" });
  assert.equal(r.status, 400, "sem aceitar os termos não cria a conta");
  assert.equal(r.corpo.codigo, "SEM_ACEITE");
  r = await nav.chamar("POST", "/api/auth/cadastro", { email: "Ana@Loja.com", senha: "senha-forte-1", empresa: "Loja da Ana", plano: "anual", termos: "2026-12-04" });
  assert.equal(r.status, 202);
  const u = await ctx.banco.um("select senha_hash, papel, email, termos_versao, termos_aceitos from usuarios");
  assert.equal(u.termos_versao, "2026-12-04");
  assert.ok(u.termos_aceitos);
  assert.equal(u.email, "ana@loja.com");
  assert.equal(u.papel, "admin");
  assert.match(u.senha_hash, /^\$2[aby]\$12\$/);
  const a0 = await ctx.banco.um("select plano, status, pago_ate from assinaturas");
  assert.deepEqual([a0.plano, a0.status, a0.pago_ate], ["anual", "teste", null], "plano escolhido no cadastro, sem cartão ainda");

  r = await nav.chamar("POST", "/api/auth/login", { email: "ana@loja.com", senha: "senha-forte-1" });
  assert.equal(r.status, 403);
  assert.equal(r.corpo.codigo, "EMAIL_NAO_CONFIRMADO");

  const link = ctx.enviados.at(-1).link;
  r = await nav.chamar("POST", "/api/auth/confirmar", { token: new URL(link).searchParams.get("confirmar") });
  assert.equal(r.status, 200);
  r = await nav.chamar("POST", "/api/auth/confirmar", { token: new URL(link).searchParams.get("confirmar") });
  assert.equal(r.status, 400, "link é de uso único");

  r = await nav.chamar("POST", "/api/auth/login", { email: "ana@loja.com", senha: "senha-forte-1" });
  assert.equal(r.status, 200);
  const cookie = r.cabecalhos.getSetCookie().join("\n");
  assert.match(cookie, /ank_sessao=[0-9a-f]{64}; HttpOnly; SameSite=Lax; Path=\//);
  assert.match(cookie, /ank_renovar=[0-9a-f]{96}; HttpOnly; SameSite=Lax; Path=\/api\/auth/);
  const s = await ctx.banco.um("select token_hash from sessoes");
  assert.notEqual(s.token_hash, nav.cookies.ank_sessao, "sessão guardada só como hash");

  r = await nav.chamar("GET", "/api/eu");
  assert.equal(r.corpo.empresa.nome, "Loja da Ana");
  assert.equal(r.corpo.situacao.estado, "sem_plano");
  assert.equal(r.corpo.usuario.senha_hash, undefined);
  // sem cartão cadastrado não grava: precisa escolher o plano antes de usar
  r = await nav.chamar("PUT", "/api/documentos/cfg", { dados: { nome: "x" } });
  assert.equal(r.status, 402);
  assert.equal(r.corpo.codigo, "SEM_PLANO");
});

test("cadastro repetido responde igual e não revela a conta", async () => {
  const nav = navegador(ctx.base);
  const a = await nav.chamar("POST", "/api/auth/cadastro", { email: "x@y.com", senha: "senha-forte-1", termos: "2026-12-04" });
  const b = await nav.chamar("POST", "/api/auth/cadastro", { email: "x@y.com", senha: "outra-senha-2", termos: "2026-12-04" });
  assert.deepEqual([a.status, a.corpo], [b.status, b.corpo]);
  assert.equal((await ctx.banco.um("select count(*)::int n from usuarios")).n, 1);
});

test("bloqueio progressivo por conta após senhas erradas, mesmo com a senha certa depois", async () => {
  await contaPronta(ctx, "b@b.com");
  const nav = navegador(ctx.base);
  for (let i = 0; i < MAX_FALHAS_CONTA; i++) {
    const r = await nav.chamar("POST", "/api/auth/login", { email: "b@b.com", senha: "errada-" + i });
    assert.equal(r.status, 401);
    assert.equal(r.corpo.erro, "E-mail ou senha incorretos.");
  }
  const r = await nav.chamar("POST", "/api/auth/login", { email: "b@b.com", senha: "senha-forte-1" });
  assert.equal(r.status, 429);
  assert.ok(Number(r.cabecalhos.get("retry-after")) >= 1);
});

test("e-mail que não existe dá a mesma resposta de senha errada", async () => {
  await contaPronta(ctx, "c@c.com");
  const nav = navegador(ctx.base);
  const a = await nav.chamar("POST", "/api/auth/login", { email: "c@c.com", senha: "errada-123" });
  const b = await nav.chamar("POST", "/api/auth/login", { email: "ninguem@c.com", senha: "errada-123" });
  assert.deepEqual([a.status, a.corpo.erro], [b.status, b.corpo.erro]);
});

test("gravação exige CSRF e origem do próprio site", async () => {
  const nav = await contaPronta(ctx);
  const doc = { dados: { nome: "Padaria", regras: [] } };
  let r = await nav.chamar("PUT", "/api/documentos/cfg", doc, { "X-CSRF-Token": "" });
  assert.equal(r.status, 403);
  assert.equal(r.corpo.codigo, "CSRF");
  r = await nav.chamar("PUT", "/api/documentos/cfg", doc, { Origin: "https://site-malicioso.com" });
  assert.equal(r.status, 403);
  r = await nav.chamar("PUT", "/api/documentos/cfg", doc);
  assert.equal(r.status, 200);
  r = await nav.chamar("PUT", "/api/documentos/../../etc", doc);
  assert.equal(r.status, 404);
  r = await nav.chamar("PUT", "/api/documentos/m-2026-13x", { dados: { itens: [] } });
  assert.equal(r.status, 400);
});

test("cada empresa só vê os próprios documentos", async () => {
  const a = await contaPronta(ctx, "a@a.com");
  const b = await contaPronta(ctx, "b@b.com");
  await a.chamar("PUT", "/api/documentos/m-2026-12", { dados: { itens: [{ id: "1", valor: 10 }] } });
  const r = await b.chamar("GET", "/api/documentos");
  assert.deepEqual(r.corpo.documentos, []);
  const r2 = await a.chamar("GET", "/api/documentos");
  assert.equal(r2.corpo.documentos[0].dados.itens[0].valor, 10);
});

test("assinatura vencida: lê, mas não grava (o servidor recusa)", async () => {
  const nav = await contaPronta(ctx);
  await nav.chamar("PUT", "/api/documentos/cfg", { dados: { nome: "P" } });
  await ctx.banco.q("update assinaturas set status = 'cancelada', teste_ate = now() - interval '5 days', pago_ate = now() - interval '1 day'");
  let r = await nav.chamar("PUT", "/api/documentos/cfg", { dados: { nome: "Q" } });
  assert.equal(r.status, 402);
  r = await nav.chamar("GET", "/api/documentos");
  assert.equal(r.corpo.documentos[0].dados.nome, "P");
});

test("papéis: somente leitura não grava; funcionário grava mas não vê a equipe", async () => {
  const dono = await contaPronta(ctx);
  for (const [email, papel] of [["leitor@p.com", "somente_leitura"], ["func@p.com", "funcionario"]]) {
    const r = await dono.chamar("POST", "/api/equipe", { email, papel });
    assert.equal(r.status, 201);
    const link = ctx.enviados.find(e => e.para === email && e.tipo === "convite").link;
    const nav = navegador(ctx.base);
    assert.equal((await nav.chamar("POST", "/api/auth/nova-senha", { token: new URL(link).searchParams.get("convite"), senha: "senha-forte-1" })).status, 200);
  }
  const leitor = navegador(ctx.base);
  await leitor.chamar("POST", "/api/auth/login", { email: "leitor@p.com", senha: "senha-forte-1" });
  assert.equal((await leitor.chamar("PUT", "/api/documentos/cfg", { dados: { nome: "x" } })).status, 403);
  assert.equal((await leitor.chamar("GET", "/api/documentos")).status, 200);

  const func = navegador(ctx.base);
  await func.chamar("POST", "/api/auth/login", { email: "func@p.com", senha: "senha-forte-1" });
  assert.equal((await func.chamar("PUT", "/api/documentos/cfg", { dados: { nome: "x" } })).status, 200);
  assert.equal((await func.chamar("GET", "/api/equipe")).status, 403);
  assert.equal((await func.chamar("DELETE", "/api/documentos/cfg")).status, 403);
});

test("a empresa nunca fica sem admin e desativar derruba a sessão", async () => {
  const dono = await contaPronta(ctx);
  const eu = (await dono.chamar("GET", "/api/eu")).corpo.usuario;
  let r = await dono.chamar("PATCH", "/api/equipe/" + eu.id, { papel: "funcionario" });
  assert.equal(r.status, 409);
  await dono.chamar("POST", "/api/equipe", { email: "f@p.com", papel: "funcionario" });
  const link = ctx.enviados.find(e => e.tipo === "convite").link;
  await navegador(ctx.base).chamar("POST", "/api/auth/nova-senha", { token: new URL(link).searchParams.get("convite"), senha: "senha-forte-1" });
  const f = navegador(ctx.base);
  await f.chamar("POST", "/api/auth/login", { email: "f@p.com", senha: "senha-forte-1" });
  const id = (await f.chamar("GET", "/api/eu")).corpo.usuario.id;
  r = await dono.chamar("PATCH", "/api/equipe/" + id, { ativo: false });
  assert.equal(r.status, 200);
  assert.equal((await f.chamar("GET", "/api/eu")).status, 401);
});

test("renovação é de uso único e sair encerra a sessão", async () => {
  const nav = await contaPronta(ctx);
  const velha = nav.cookies.ank_renovar;
  let r = await nav.chamar("POST", "/api/auth/renovar");
  assert.equal(r.status, 200);
  assert.notEqual(nav.cookies.ank_renovar, velha);
  const ladrao = navegador(ctx.base);
  ladrao.cookies.ank_renovar = velha;
  assert.equal((await ladrao.chamar("POST", "/api/auth/renovar")).status, 401);

  const sessao = nav.cookies.ank_sessao;
  assert.equal((await nav.chamar("POST", "/api/auth/sair")).status, 200);
  const outro = navegador(ctx.base);
  outro.cookies.ank_sessao = sessao;
  assert.equal((await outro.chamar("GET", "/api/eu")).status, 401);
});

test("esqueci a senha: link de 1 uso, troca a senha e derruba as sessões antigas", async () => {
  const nav = await contaPronta(ctx);
  const anon = navegador(ctx.base);
  assert.equal((await anon.chamar("POST", "/api/auth/esqueci", { email: "nao@existe.com" })).status, 202);
  assert.equal((await anon.chamar("POST", "/api/auth/esqueci", { email: "dono@empresa.com" })).status, 202);
  const token = new URL(ctx.enviados.at(-1).link).searchParams.get("senha");
  assert.equal((await anon.chamar("POST", "/api/auth/nova-senha", { token, senha: "curta" })).status, 400);
  assert.equal((await anon.chamar("POST", "/api/auth/nova-senha", { token, senha: "nova-senha-123" })).status, 200);
  assert.equal((await anon.chamar("POST", "/api/auth/nova-senha", { token, senha: "outra-senha-123" })).status, 400);
  assert.equal((await nav.chamar("GET", "/api/eu")).status, 401);
  assert.equal((await anon.chamar("POST", "/api/auth/login", { email: "dono@empresa.com", senha: "nova-senha-123" })).status, 200);
});

test("painel admin: só o dono do Ankorix vê; libera dias e dá acesso a outro admin", async () => {
  const dono = await contaPronta(ctx, "fabio@ankorix.com");
  const cliente = await contaPronta(ctx, "cliente@loja.com", "senha-forte-1", "Loja", false);
  assert.equal((await cliente.chamar("GET", "/api/admin/empresas")).status, 403);
  await ctx.banco.q("update usuarios set dono_sistema = true where email = 'fabio@ankorix.com'");
  let r = await dono.chamar("GET", "/api/admin/empresas");
  assert.equal(r.status, 200);
  const loja = r.corpo.empresas.find(e => e.empresa === "Loja");
  assert.equal(loja.email, "cliente@loja.com");
  r = await dono.chamar("POST", `/api/admin/empresas/${loja.id}/liberar`, { dias: 30 });
  assert.equal(r.status, 200);
  const a = await ctx.banco.um("select plano, pago_ate from assinaturas where empresa_id = $1", [loja.id]);
  assert.equal(a.plano, "cortesia");
  assert.ok(a.pago_ate > new Date(Date.now() + 29 * 86400000));

  assert.equal((await dono.chamar("POST", "/api/admin/donos", { email: "cliente@loja.com", dono: true })).status, 200);
  assert.equal((await cliente.chamar("GET", "/api/admin/empresas")).status, 200);
  assert.equal((await dono.chamar("POST", "/api/admin/donos", { email: "fabio@ankorix.com", dono: false })).status, 409);
  const ev = await ctx.banco.q("select acao from auditoria where acao like 'admin_%' order by id");
  assert.deepEqual(ev.rows.map(e => e.acao), ["admin_liberou_dias", "admin_dado"]);
});

test("Mercado Pago: link de pagamento e aviso que libera a empresa", async () => {
  await ctx.parar();
  const chamadas = [];
  const proxima = new Date(Date.now() + 30 * 86400000).toISOString();
  let empresaId;
  const mp = {
    configurado: true,
    async chamar(caminho, init = {}) {
      chamadas.push([caminho, init.body && JSON.parse(init.body)]);
      if (caminho === "/preapproval") return { id: "pre-1", init_point: "https://mp.test/pagar" };
      if (caminho === "/preapproval/pre-1" && init.method === "PUT") return { id: "pre-1", status: "cancelled" };
      if (caminho === "/preapproval/pre-1") return { id: "pre-1", status: "authorized", next_payment_date: proxima, external_reference: `${empresaId}|mensal|t`, summarized: { charged_quantity: 0 } };
      throw new Error("inesperado " + caminho);
    },
  };
  ctx = await subir({ mp });
  const nav = await contaPronta(ctx, "dono@empresa.com", "senha-forte-1", "Padaria", false);
  empresaId = (await nav.chamar("GET", "/api/eu")).corpo.empresa.id;
  let r = await nav.chamar("POST", "/api/assinatura/pagar", { plano: "mensal" });
  assert.equal(r.corpo.url, "https://mp.test/pagar");
  assert.equal(chamadas[0][1].auto_recurring.transaction_amount, 70);
  // 7 dias grátis: cartão agora, primeira cobrança no 8º dia
  assert.equal(chamadas[0][1].external_reference, `${empresaId}|mensal|t`);
  const inicio = Date.parse(chamadas[0][1].auto_recurring.start_date) - Date.now();
  assert.ok(inicio > 6.9 * 86400000 && inicio < 7.1 * 86400000, "primeira cobrança em 7 dias");

  process.env.MP_WEBHOOK_SECRET = "segredo-teste";
  const anon = navegador(ctx.base);
  r = await anon.chamar("POST", "/api/webhooks/mercadopago", { type: "subscription_preapproval", data: { id: "pre-1" } }, { "x-signature": "ts=1,v1=errado", "x-request-id": "req" });
  assert.equal(r.status, 401);
  const v1 = crypto.createHmac("sha256", "segredo-teste").update("id:pre-1;request-id:req;ts:1;").digest("hex");
  r = await anon.chamar("POST", "/api/webhooks/mercadopago", { type: "subscription_preapproval", data: { id: "pre-1" } }, { "x-signature": `ts=1,v1=${v1}`, "x-request-id": "req" });
  delete process.env.MP_WEBHOOK_SECRET;
  assert.equal(r.status, 200);
  const a = await ctx.banco.um("select plano, status, pago_ate, teste_ate, teste_usado from assinaturas");
  assert.equal(a.status, "ativa");
  assert.equal(a.plano, "mensal");
  assert.equal(a.teste_usado, true);
  assert.ok(a.pago_ate > new Date(proxima));
  assert.equal(a.teste_ate.toISOString(), new Date(proxima).toISOString(), "teste vai até a primeira cobrança");
  r = await nav.chamar("GET", "/api/eu");
  assert.equal(r.corpo.situacao.estado, "teste");
  assert.equal((await nav.chamar("PUT", "/api/documentos/cfg", { dados: { nome: "ok" } })).status, 200, "no teste com cartão grava");

  // já com assinatura ativa não abre outra
  assert.equal((await nav.chamar("POST", "/api/assinatura/pagar", { plano: "anual" })).status, 409);
  // cancelar no teste: o Mercado Pago para de cobrar e o acesso vai até o fim do teste
  r = await nav.chamar("POST", "/api/assinatura/cancelar");
  assert.equal(r.status, 200);
  assert.deepEqual(chamadas.at(-1), ["/preapproval/pre-1", { status: "cancelled" }]);
  assert.equal((await ctx.banco.um("select status from assinaturas")).status, "cancelada");
  assert.equal((await nav.chamar("PUT", "/api/documentos/cfg", { dados: { nome: "ainda" } })).status, 200);

  // assinar de novo depois de usar o teste: cobrança na hora, sem start_date
  r = await nav.chamar("POST", "/api/assinatura/pagar", { plano: "anual" });
  assert.equal(r.status, 200);
  const novo = chamadas.filter(c => c[0] === "/preapproval").at(-1)[1];
  assert.equal(novo.auto_recurring.start_date, undefined);
  assert.equal(novo.external_reference, `${empresaId}|anual`);
});

test("regras do Mercado Pago batem com os preços do site", () => {
  const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
  const site = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../../js/dominio/assinatura.js"), "utf8") + ";this.P=PLANOS_ANKORIX", site);
  for (const k of Object.keys(mpRegras.PLANOS)) {
    assert.equal(site.P[k].valor, mpRegras.PLANOS[k].valor);
    assert.equal(site.P[k].meses, mpRegras.PLANOS[k].meses);
  }
  assert.equal(mpRegras.lerReferencia("nao-e-uuid|mensal"), null);
  assert.equal(mpRegras.mudancaDaAssinatura({ status: "pending", external_reference: "x" }), null);
});

test("cabeçalhos de segurança e health check", async () => {
  const r = await fetch(ctx.base + "/healthz");
  assert.equal(r.status, 200);
  const a = await fetch(ctx.base + "/api/eu");
  assert.equal(a.status, 401);
  assert.equal(a.headers.get("x-frame-options"), "DENY");
  assert.equal(a.headers.get("x-content-type-options"), "nosniff");
  assert.match(a.headers.get("content-security-policy"), /default-src 'none'/);
  assert.equal(a.headers.get("cache-control"), "no-store");
});

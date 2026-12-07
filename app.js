/* Rotas do servidor do Ankorix. Tudo em /api; o site em si é servido pelo Caddy.
   Regras de segurança iguais às do CRM: sessão em cookie HttpOnly, CSRF em toda gravação,
   papel conferido no servidor, limite de tentativas e auditoria das ações importantes. */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const seg = require("./seguranca");
const { criarContas, PAPEIS, SENHA_MIN, emailValido, senhaValida } = require("./contas");
const { PLANOS, pedidoAssinatura, mudancaDaAssinatura, avisoAutentico, clienteMercadoPago } = require("./mercadopago");
const { criarEmail } = require("./email");
const { log } = require("./log");

const ID_DOC = /^(cfg|m-\d{4}-\d{2})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GRAVA = new Set(["POST", "PUT", "PATCH", "DELETE"]);

class ErroHttp extends Error {
  constructor(status, mensagem, codigo) { super(mensagem); this.status = status; this.codigo = codigo; }
}
const erro = (status, mensagem, codigo) => { throw new ErroHttp(status, mensagem, codigo); };

function lerCookies(cabecalho = "") {
  const r = {};
  for (const parte of String(cabecalho).split(";")) {
    const i = parte.indexOf("=");
    if (i > 0) r[parte.slice(0, i).trim()] = parte.slice(i + 1).trim();
  }
  return r;
}

function lerCorpo(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const partes = [];
    let bytes = 0, grande = false;
    req.on("data", c => {
      bytes += c.length;
      if (bytes > maxBytes) { if (!grande) reject(new ErroHttp(413, "Dados grandes demais.")); grande = true; return; }
      partes.push(c);
    });
    req.on("end", () => {
      if (grande) return;
      const texto = Buffer.concat(partes).toString("utf8");
      if (!texto) return resolve({});
      try {
        const j = JSON.parse(texto);
        resolve(j && typeof j === "object" ? j : {});
      } catch { reject(new ErroHttp(400, "JSON inválido.")); }
    });
    req.on("error", reject);
  });
}

function criarApp({ banco, email = criarEmail(), mp = clienteMercadoPago(), agora = () => new Date() } = {}) {
  const contas = criarContas(banco);
  const producao = process.env.NODE_ENV === "production";
  const SITE = (process.env.SITE_URL || "http://localhost:3100/").replace(/\/?$/, "/");
  const ORIGEM = new URL(SITE).origin;
  const seguro = producao ? "; Secure" : "";

  const cookiesSessao = s => [
    `ank_sessao=${s.token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800${seguro}`,
    `ank_renovar=${s.renovar}; HttpOnly; SameSite=Lax; Path=/api/auth; Max-Age=2592000${seguro}`,
  ];
  const cookiesApagar = [
    `ank_sessao=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${seguro}`,
    `ank_renovar=; HttpOnly; SameSite=Lax; Path=/api/auth; Max-Age=0${seguro}`,
  ];

  async function auditar(acao, { usuario, empresaId, entidade, entidadeId, detalhes, ip } = {}) {
    try {
      await banco.q("insert into auditoria (empresa_id, usuario_id, acao, entidade, entidade_id, detalhes, ip) values ($1,$2,$3,$4,$5,$6,$7)",
        [empresaId || (usuario && usuario.empresa_id) || null, (usuario && usuario.id) || null, acao, entidade || null,
          entidadeId || null, detalhes ? JSON.stringify(seg.semSegredos(detalhes)) : null, ip || null]);
    } catch (e) { log("error", "auditoria_falhou", { acao, mensagem: e.message }); }
  }

  /* Situação da assinatura, igual a js/dominio/assinatura.js no site. */
  /* Quem libera o uso é pago_ate: cartão cadastrado (cobre os 7 dias grátis), pagamento em dia ou cortesia.
     Conta sem cartão ("sem_plano") só lê, até escolher o plano. */
  function situacao(a, dono) {
    const n = agora().getTime();
    const pago = a && a.pago_ate ? new Date(a.pago_ate).getTime() : 0;
    const teste = a && a.teste_ate ? new Date(a.teste_ate).getTime() : 0;
    const estado = pago > n ? (teste > n && a.plano !== "cortesia" && a.status !== "teste" ? "teste" : "ativa")
      : !a || a.status === "teste" ? "sem_plano" : "vencida";
    return { estado, acesso: Boolean(dono) || estado === "ativa" || estado === "teste" };
  }

  const assinaturaDe = empresaId => banco.um("select plano, status, teste_ate, pago_ate, teste_usado, mp_assinatura, criado from assinaturas where empresa_id = $1", [empresaId]);

  /* ---------- quem está chamando ---------- */
  async function exigirLogin(ctx) {
    const u = await contas.usuarioDaSessao(ctx.cookies.ank_sessao);
    if (!u) erro(401, "Entre na sua conta.", "SEM_SESSAO");
    if (GRAVA.has(ctx.metodo) && !contas.csrfConfere(u, ctx.req.headers["x-csrf-token"])) erro(403, "Sessão desatualizada. Recarregue a página.", "CSRF");
    delete u.csrf_hash;
    ctx.usuario = u;
    return u;
  }
  const exigirPapel = (u, ...papeis) => { if (!papeis.includes(u.papel)) erro(403, "Seu acesso não permite isso.", "PAPEL"); };
  const exigirDono = u => { if (!u.dono_sistema) erro(403, "Só o administrador do Ankorix vê isso.", "PAPEL"); };

  async function exigirAcessoGravacao(u) {
    exigirPapel(u, "admin", "funcionario");
    const s = situacao(await assinaturaDe(u.empresa_id), u.dono_sistema);
    if (s.estado === "sem_plano" && !s.acesso) erro(402, "Escolha o plano e cadastre o cartão para começar os 7 dias grátis.", "SEM_PLANO");
    if (!s.acesso) erro(402, "Sua assinatura venceu: assine para voltar a lançar.", "ASSINATURA_VENCIDA");
  }

  async function mandarLink(usuarioId, para, tipo, extra) {
    const token = await contas.criarLink(usuarioId, tipo);
    const rota = { confirmar: "confirmar", senha: "senha", convite: "convite" }[tipo];
    try { await email.enviar(para, tipo, `${SITE}?${rota}=${token}`, extra); }
    catch (e) { log("error", "email_falhou", { tipo, mensagem: e.message }); }
  }

  /* ---------- rotas ---------- */
  const rotas = [];
  const rota = (metodo, padrao, fn) => rotas.push({ metodo, padrao, fn });

  /* Login */
  rota("POST", "/api/auth/cadastro", async ctx => {
    if (!seg.emailPorIp.conferir(ctx.ip)) erro(429, "Muitas tentativas. Espere alguns minutos.", "LIMITE");
    const { email: e, senha, nome, empresa, plano, termos } = await lerCorpo(ctx.req);
    if (!emailValido(e)) erro(400, "Escreva um e-mail válido.");
    if (!senhaValida(senha)) erro(400, `A senha precisa ter pelo menos ${SENHA_MIN} caracteres.`);
    // versão dos Termos de Uso e da Política de Privacidade aceita na tela (fica guardada como prova)
    if (typeof termos !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(termos)) erro(400, "Para criar a conta, aceite os Termos de Uso e a Política de Privacidade.", "SEM_ACEITE");
    const u = await contas.cadastrar({ email: e, senha, nome, empresa, plano: PLANOS[plano] ? plano : null, termos });
    if (u) {
      await auditar("conta_criada", { usuario: { id: u.id, empresa_id: u.empresa_id }, ip: ctx.ip });
      await mandarLink(u.id, u.email, "confirmar");
    }
    // mesma resposta com ou sem conta, para não revelar quem já está cadastrado
    return { status: 202, corpo: { ok: true } };
  });

  rota("POST", "/api/auth/confirmar", async ctx => {
    if (!seg.linkPorIp.conferir(ctx.ip)) erro(429, "Muitas tentativas. Espere alguns minutos.", "LIMITE");
    const { token } = await lerCorpo(ctx.req);
    const id = await contas.confirmarEmail(token);
    if (!id) erro(400, "Esse link já foi usado ou expirou. Entre com sua senha ou peça outro.", "LINK_INVALIDO");
    await auditar("email_confirmado", { usuario: await contas.porId(id), ip: ctx.ip });
    return { corpo: { ok: true } };
  });

  rota("POST", "/api/auth/login", async ctx => {
    if (!seg.loginPorIp.conferir(ctx.ip)) erro(429, "Muitas tentativas. Tente de novo mais tarde.", "LIMITE");
    const { email: e, senha } = await lerCorpo(ctx.req);
    if (typeof e !== "string" || typeof senha !== "string" || !e || !senha || e.length > 254 || senha.length > 1024) erro(401, "E-mail ou senha incorretos.", "CREDENCIAIS");
    const trava = seg.contaTravada(e);
    if (trava.travada) return { status: 429, corpo: { erro: "Muitas tentativas. Tente de novo em instantes.", codigo: "LIMITE" }, cabecalhos: { "Retry-After": String(Math.ceil(trava.esperaMs / 1000)) } };
    const u = await contas.porEmail(e);
    if (!(await contas.senhaConfere(u, senha))) {
      seg.registrarFalha(e);
      erro(401, "E-mail ou senha incorretos.", "CREDENCIAIS");
    }
    seg.limparFalhas(e);
    if (!u.email_confirmado) {
      await mandarLink(u.id, u.email, "confirmar");
      erro(403, "Confirme seu e-mail pelo link que enviamos antes de entrar. Mandamos de novo agora.", "EMAIL_NAO_CONFIRMADO");
    }
    const s = await contas.abrirSessao(u.id);
    await auditar("login", { usuario: u, ip: ctx.ip });
    return { corpo: { ok: true, csrf: s.csrf }, cabecalhos: { "Set-Cookie": cookiesSessao(s) } };
  });

  rota("POST", "/api/auth/renovar", async ctx => {
    const s = await contas.renovar(ctx.cookies.ank_renovar);
    if (!s) return { status: 401, corpo: { erro: "Entre de novo.", codigo: "SEM_SESSAO" }, cabecalhos: { "Set-Cookie": cookiesApagar } };
    return { corpo: { ok: true, csrf: s.csrf }, cabecalhos: { "Set-Cookie": cookiesSessao(s) } };
  });

  rota("POST", "/api/auth/sair", async ctx => {
    const u = await contas.usuarioDaSessao(ctx.cookies.ank_sessao);
    if (u && contas.csrfConfere(u, ctx.req.headers["x-csrf-token"])) await auditar("sair", { usuario: u, ip: ctx.ip });
    else if (u) erro(403, "Sessão desatualizada. Recarregue a página.", "CSRF");
    await contas.fecharSessao(ctx.cookies.ank_sessao, ctx.cookies.ank_renovar);
    return { corpo: { ok: true }, cabecalhos: { "Set-Cookie": cookiesApagar } };
  });

  /* Novo token CSRF para a aba que acabou de abrir (a sessão vem do cookie). */
  rota("GET", "/api/auth/csrf", async ctx => {
    await exigirLogin(ctx);
    return { corpo: { csrf: await contas.novoCsrf(ctx.cookies.ank_sessao) } };
  });

  rota("POST", "/api/auth/esqueci", async ctx => {
    if (!seg.emailPorIp.conferir(ctx.ip)) erro(429, "Muitas tentativas. Espere alguns minutos.", "LIMITE");
    const { email: e } = await lerCorpo(ctx.req);
    if (!emailValido(e)) erro(400, "Escreva um e-mail válido.");
    const u = await contas.porEmail(e);
    if (u && u.ativo) await mandarLink(u.id, u.email, "senha");
    return { status: 202, corpo: { ok: true } };
  });

  rota("POST", "/api/auth/nova-senha", async ctx => {
    if (!seg.linkPorIp.conferir(ctx.ip)) erro(429, "Muitas tentativas. Espere alguns minutos.", "LIMITE");
    const { token, senha } = await lerCorpo(ctx.req);
    if (!senhaValida(senha)) erro(400, `A senha precisa ter pelo menos ${SENHA_MIN} caracteres.`);
    const id = await contas.definirSenha(token, senha);
    if (!id) erro(400, "Esse link já foi usado ou expirou. Peça outro.", "LINK_INVALIDO");
    await auditar("senha_redefinida", { usuario: await contas.porId(id), ip: ctx.ip });
    return { corpo: { ok: true } };
  });

  rota("GET", "/api/eu", async ctx => {
    const u = await exigirLogin(ctx);
    const empresa = await banco.um("select id, nome from empresas where id = $1", [u.empresa_id]);
    const a = await assinaturaDe(u.empresa_id);
    return { corpo: { usuario: u, empresa, assinatura: a, situacao: situacao(a, u.dono_sistema) } };
  });

  rota("POST", "/api/eu/senha", async ctx => {
    const u = await exigirLogin(ctx);
    const { atual, nova } = await lerCorpo(ctx.req);
    if (!senhaValida(nova)) erro(400, `A senha nova precisa ter pelo menos ${SENHA_MIN} caracteres.`);
    if (!(await contas.senhaConfere(await contas.porEmail(u.email), atual))) erro(400, "A senha atual não confere.");
    await contas.trocarSenha(u.id, nova);
    await auditar("senha_trocada", { usuario: u, ip: ctx.ip });
    const s = await contas.abrirSessao(u.id);
    return { corpo: { ok: true, csrf: s.csrf }, cabecalhos: { "Set-Cookie": cookiesSessao(s) } };
  });

  /* Caixa da empresa */
  rota("GET", "/api/documentos", async ctx => {
    const u = await exigirLogin(ctx);
    const r = await banco.q("select id, dados, versao, atualizado from documentos where empresa_id = $1 order by id", [u.empresa_id]);
    return { corpo: { documentos: r.rows } };
  });

  rota("PUT", /^\/api\/documentos\/([^/]+)$/, async (ctx, [id]) => {
    const u = await exigirLogin(ctx);
    if (!ID_DOC.test(id)) erro(400, "Documento inválido.");
    await exigirAcessoGravacao(u);
    const { dados } = await lerCorpo(ctx.req, 4 * 1024 * 1024);
    if (!dados || typeof dados !== "object" || Array.isArray(dados)) erro(400, "Dados inválidos.");
    if (id !== "cfg" && !Array.isArray(dados.itens)) erro(400, "Dados do mês inválidos.");
    const r = await banco.um(`insert into documentos (empresa_id, id, dados) values ($1, $2, $3)
       on conflict (empresa_id, id) do update set dados = excluded.dados, versao = documentos.versao + 1, atualizado = now()
       returning versao, atualizado`, [u.empresa_id, id, JSON.stringify(dados)]);
    if (id === "cfg" && typeof dados.nome === "string" && dados.nome.trim())
      await banco.q("update empresas set nome = $2 where id = $1", [u.empresa_id, dados.nome.trim().slice(0, 120)]);
    return { corpo: r };
  });

  rota("DELETE", /^\/api\/documentos\/([^/]+)$/, async (ctx, [id]) => {
    const u = await exigirLogin(ctx);
    if (!ID_DOC.test(id)) erro(400, "Documento inválido.");
    await exigirAcessoGravacao(u);
    exigirPapel(u, "admin");
    await banco.q("delete from documentos where empresa_id = $1 and id = $2", [u.empresa_id, id]);
    await auditar("documento_apagado", { usuario: u, entidade: "documento", entidadeId: id, ip: ctx.ip });
    return { corpo: { ok: true } };
  });

  /* Equipe: o admin da empresa convida, muda papel e desativa. */
  rota("GET", "/api/equipe", async ctx => {
    const u = await exigirLogin(ctx);
    exigirPapel(u, "admin");
    return { corpo: { equipe: await contas.equipe(u.empresa_id) } };
  });

  rota("POST", "/api/equipe", async ctx => {
    const u = await exigirLogin(ctx);
    exigirPapel(u, "admin");
    const { email: e, nome, papel } = await lerCorpo(ctx.req);
    if (!emailValido(e)) erro(400, "Escreva um e-mail válido.");
    if (!PAPEIS.includes(papel)) erro(400, "Escolha o tipo de acesso.");
    const m = await contas.convidar(u.empresa_id, { email: e, nome, papel });
    if (!m) erro(409, "Esse e-mail já tem conta no Ankorix.");
    const emp = await banco.um("select nome from empresas where id = $1", [u.empresa_id]);
    await mandarLink(m.id, m.email, "convite", emp.nome);
    await auditar("membro_convidado", { usuario: u, entidade: "usuario", entidadeId: m.id, detalhes: { papel }, ip: ctx.ip });
    return { status: 201, corpo: { id: m.id } };
  });

  rota("PATCH", /^\/api\/equipe\/([^/]+)$/, async (ctx, [id]) => {
    const u = await exigirLogin(ctx);
    exigirPapel(u, "admin");
    if (!UUID.test(id)) erro(400, "Pessoa inválida.");
    const { papel, ativo } = await lerCorpo(ctx.req);
    if (papel !== undefined && !PAPEIS.includes(papel)) erro(400, "Tipo de acesso inválido.");
    if (ativo !== undefined && typeof ativo !== "boolean") erro(400, "Valor inválido.");
    const r = await contas.mudarMembro(u.empresa_id, id, { papel, ativo });
    if (r.erro === "nao_encontrado") erro(404, "Pessoa não encontrada.");
    if (r.erro === "ultimo_admin") erro(409, "A empresa precisa de pelo menos um administrador ativo.");
    await auditar("membro_alterado", { usuario: u, entidade: "usuario", entidadeId: id, detalhes: { papel, ativo }, ip: ctx.ip });
    return { corpo: { ok: true } };
  });

  rota("GET", "/api/auditoria", async ctx => {
    const u = await exigirLogin(ctx);
    exigirPapel(u, "admin");
    const r = await banco.q(`select a.acao, a.entidade, a.entidade_id, a.detalhes, a.criado, u.email
       from auditoria a left join usuarios u on u.id = a.usuario_id
       where a.empresa_id = $1 order by a.criado desc, a.id desc limit 200`, [u.empresa_id]);
    return { corpo: { eventos: r.rows } };
  });

  /* Assinatura */
  rota("POST", "/api/assinatura/pagar", async ctx => {
    const u = await exigirLogin(ctx);
    exigirPapel(u, "admin");
    if (!mp.configurado) erro(503, "O pagamento ainda não foi configurado. Fale com o suporte.");
    const { plano } = await lerCorpo(ctx.req);
    if (!PLANOS[plano]) erro(400, "Plano inválido.");
    const a = await assinaturaDe(u.empresa_id);
    const s = situacao(a, false);
    if ((s.estado === "ativa" || s.estado === "teste") && a.status === "ativa") erro(409, "Sua assinatura já está ativa. Para trocar de plano, cancele a atual primeiro.");
    // 7 dias grátis só na primeira vez; quem já usou o teste é cobrado na hora
    const pedido = pedidoAssinatura(plano, u.empresa_id, u.email, SITE + "?assinatura=ok", !(a && a.teste_usado), agora());
    const pre = await mp.chamar("/preapproval", { method: "POST", body: JSON.stringify(pedido) });
    await banco.q("update assinaturas set mp_assinatura = $2, atualizado = now() where empresa_id = $1", [u.empresa_id, String(pre.id)]);
    await auditar("pagamento_iniciado", { usuario: u, detalhes: { plano }, ip: ctx.ip });
    return { corpo: { url: pre.init_point } };
  });

  /* Cancelar: o Mercado Pago para de cobrar; o acesso vale até o fim do que já foi pago (ou do teste). */
  rota("POST", "/api/assinatura/cancelar", async ctx => {
    const u = await exigirLogin(ctx);
    exigirPapel(u, "admin");
    const a = await assinaturaDe(u.empresa_id);
    if (!a || !a.mp_assinatura || a.status !== "ativa") erro(400, "Não há assinatura ativa para cancelar.");
    if (!mp.configurado) erro(503, "O pagamento ainda não foi configurado. Fale com o suporte.");
    await mp.chamar(`/preapproval/${encodeURIComponent(a.mp_assinatura)}`, { method: "PUT", body: JSON.stringify({ status: "cancelled" }) });
    await banco.q("update assinaturas set status = 'cancelada', atualizado = now() where empresa_id = $1", [u.empresa_id]);
    await auditar("assinatura_cancelada_pelo_cliente", { usuario: u, ip: ctx.ip });
    return { corpo: { ok: true } };
  });

  /* Aviso do Mercado Pago. Sempre relê a assinatura na API com o nosso token: aviso falso não libera ninguém. */
  rota("POST", "/api/webhooks/mercadopago", async ctx => {
    if (!seg.avisoPorIp.conferir(ctx.ip)) erro(429, "Limite.", "LIMITE");
    const corpo = await lerCorpo(ctx.req);
    const tipo = String(corpo.type || ctx.url.searchParams.get("type") || ctx.url.searchParams.get("topic") || "");
    const id = String((corpo.data && corpo.data.id) || ctx.url.searchParams.get("data.id") || ctx.url.searchParams.get("id") || "");
    if (!id || !/^[\w-]{1,80}$/.test(id)) return { corpo: { ignorado: true } };
    const segredo = process.env.MP_WEBHOOK_SECRET;
    if (segredo && !avisoAutentico(ctx.req.headers["x-signature"], ctx.req.headers["x-request-id"], id, segredo)) erro(401, "Aviso sem assinatura válida.");
    if (!mp.configurado) erro(503, "Pagamento não configurado.");
    let preId = "";
    if (tipo.includes("authorized_payment")) preId = String((await mp.chamar(`/authorized_payments/${id}`)).preapproval_id || "");
    else if (tipo.includes("preapproval")) preId = id;
    if (!preId) return { corpo: { ignorado: true } };
    const m = mudancaDaAssinatura(await mp.chamar(`/preapproval/${encodeURIComponent(preId)}`), agora());
    if (m) {
      await banco.q(`update assinaturas set plano = $2, status = $3, mp_assinatura = $4,
                     pago_ate = coalesce($5::timestamptz, pago_ate), teste_ate = coalesce($6::timestamptz, teste_ate),
                     teste_usado = teste_usado or $7, atualizado = now()
                     where empresa_id = $1 or mp_assinatura = $4`,
        [m.empresa_id, m.plano, m.status, m.mp_assinatura, m.pago_ate || null, m.teste_ate || null, Boolean(m.teste_usado)]);
      await auditar("assinatura_" + m.status, { empresaId: m.empresa_id, detalhes: { plano: m.plano, pago_ate: m.pago_ate }, ip: ctx.ip });
    }
    return { corpo: { ok: true } };
  });

  /* Painel do dono do Ankorix */
  rota("GET", "/api/admin/empresas", async ctx => {
    exigirDono(await exigirLogin(ctx));
    const r = await banco.q(`select e.id, e.nome as empresa, e.ativa, e.criado,
        (select u.email from usuarios u where u.empresa_id = e.id and u.papel = 'admin' order by u.criado limit 1) as email,
        (select count(*)::int from usuarios u where u.empresa_id = e.id) as pessoas,
        a.plano, a.status, a.teste_ate, a.pago_ate,
        (select max(d.atualizado) from documentos d where d.empresa_id = e.id) as ultimo_uso,
        (select coalesce(sum(jsonb_array_length(coalesce(d.dados -> 'itens', '[]'::jsonb))), 0)::int
           from documentos d where d.empresa_id = e.id and d.id like 'm-%') as lancamentos
      from empresas e left join assinaturas a on a.empresa_id = e.id order by e.criado desc`);
    return { corpo: { empresas: r.rows } };
  });

  rota("POST", /^\/api\/admin\/empresas\/([^/]+)\/liberar$/, async (ctx, [id]) => {
    const u = await exigirLogin(ctx);
    exigirDono(u);
    if (!UUID.test(id)) erro(400, "Empresa inválida.");
    const { dias } = await lerCorpo(ctx.req);
    if (!Number.isInteger(dias) || dias < 1 || dias > 3660) erro(400, "Escolha de 1 a 3660 dias.");
    const r = await banco.q(`update assinaturas set pago_ate = greatest(coalesce(pago_ate, now()), now()) + make_interval(days => $2),
        plano = case when status = 'ativa' and plano in ('mensal', 'anual') and coalesce(pago_ate, '-infinity') > now() then plano else 'cortesia' end, teste_ate = least(teste_ate, now()), status = 'ativa', atualizado = now()
      where empresa_id = $1`, [id, dias]);
    if (!r.rowCount) erro(404, "Empresa não encontrada.");
    await auditar("admin_liberou_dias", { usuario: u, empresaId: id, entidade: "empresa", entidadeId: id, detalhes: { dias }, ip: ctx.ip });
    return { corpo: { ok: true } };
  });

  rota("GET", "/api/admin/donos", async ctx => {
    exigirDono(await exigirLogin(ctx));
    return { corpo: { donos: (await banco.q("select id, email, nome from usuarios where dono_sistema order by email")).rows } };
  });

  /* Dá ou tira o acesso de administrador do Ankorix de alguém que já tem conta. */
  rota("POST", "/api/admin/donos", async ctx => {
    const u = await exigirLogin(ctx);
    exigirDono(u);
    const { email: e, dono } = await lerCorpo(ctx.req);
    if (!emailValido(e) || typeof dono !== "boolean") erro(400, "Dados inválidos.");
    const alvo = await contas.porEmail(e);
    if (!alvo) erro(404, "Essa pessoa ainda não tem conta no Ankorix. Peça para ela criar a conta primeiro.");
    if (!dono && alvo.id === u.id) erro(409, "Você não pode tirar o seu próprio acesso.");
    await banco.q("update usuarios set dono_sistema = $2, atualizado = now() where id = $1", [alvo.id, dono]);
    await auditar(dono ? "admin_dado" : "admin_retirado", { usuario: u, entidade: "usuario", entidadeId: alvo.id, ip: ctx.ip });
    return { corpo: { ok: true } };
  });

  /* ---------- site (só no desenvolvimento; em produção quem serve é o Caddy) ---------- */
  const PASTA_SITE = process.env.SERVIR_SITE ? path.resolve(process.env.SERVIR_SITE) : null;
  const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
  function servirArquivo(req, res, caminho) {
    const alvo = path.resolve(PASTA_SITE, "." + decodeURIComponent(caminho === "/" ? "/index.html" : caminho));
    if (!alvo.startsWith(PASTA_SITE + path.sep) || /[\\/](servidor|\.git|\.claude|backup)[\\/]/.test(alvo.slice(PASTA_SITE.length))) { res.writeHead(404); return res.end(); }
    fs.readFile(alvo, (e, conteudo) => {
      if (e) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": TIPOS[path.extname(alvo)] || "application/octet-stream", "Cache-Control": "no-cache" });
      res.end(conteudo);
    });
  }

  /* ---------- despacho ---------- */
  return async function tratar(req, res) {
    const idReq = crypto.randomUUID();
    const url = new URL(req.url, "http://localhost");
    const caminho = url.pathname;
    const ip = seg.ipDoCliente(req);
    const responder = (status, corpo, cabecalhos = {}) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "X-Request-Id": idReq, ...cabecalhos });
      res.end(status === 204 ? undefined : JSON.stringify(corpo));
    };

    if (!caminho.startsWith("/api/") && caminho !== "/healthz" && caminho !== "/readyz") {
      if (PASTA_SITE && req.method === "GET") return servirArquivo(req, res, caminho);
      res.writeHead(404); return res.end();
    }
    seg.cabecalhosSeguranca(res);
    if (caminho === "/healthz") return responder(200, { status: "ok", servico: "ankorix" });
    if (!seg.geralPorIp.conferir(ip)) return responder(429, { erro: "Muitas requisições.", codigo: "LIMITE" }, { "Retry-After": "60" });
    if (caminho === "/readyz") {
      try { await banco.q("select 1"); return responder(200, { status: "pronto" }); }
      catch { return responder(503, { erro: "Banco fora do ar." }); }
    }

    // Gravação só pode vir do próprio site (o aviso do Mercado Pago não manda Origin).
    const origem = req.headers.origin;
    if (GRAVA.has(req.method) && origem && origem !== ORIGEM) return responder(403, { erro: "Origem não permitida.", codigo: "ORIGEM" });

    const ctx = { req, url, ip, metodo: req.method, cookies: lerCookies(req.headers.cookie) };
    for (const r of rotas) {
      if (r.metodo !== req.method) continue;
      const m = typeof r.padrao === "string" ? (r.padrao === caminho ? [] : null) : (caminho.match(r.padrao) || null);
      if (!m) continue;
      try {
        const out = await r.fn(ctx, typeof r.padrao === "string" ? [] : m.slice(1).map(decodeURIComponent));
        return responder(out.status || 200, out.corpo, out.cabecalhos);
      } catch (e) {
        if (e instanceof ErroHttp) return responder(e.status, { erro: e.message, codigo: e.codigo || "ERRO" });
        log("error", "erro_interno", { idReq, caminho, mensagem: e.message });
        return responder(500, { erro: "Algo deu errado aqui. Tente de novo em instantes.", codigo: "INTERNO" });
      }
    }
    return responder(404, { erro: "Rota não encontrada.", codigo: "NAO_ENCONTRADA" });
  };
}

module.exports = { criarApp, lerCookies };

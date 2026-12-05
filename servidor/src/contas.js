/* Contas, sessões e links por e-mail. Mesmo esquema do CRM (backend/src/modules/auth/auth.repository.js):
   bcrypt custo 12, sessão de 8 horas e renovação de 30 dias guardadas só como hash,
   CSRF por sessão e comparação de senha em tempo constante mesmo quando o e-mail não existe. */
const bcrypt = require("bcryptjs");
const { hash, tokenAleatorio, iguais } = require("./seguranca");

const SESSAO_MS = 8 * 60 * 60 * 1000;
const RENOVACAO_MS = 30 * 24 * 60 * 60 * 1000;
const LINK_MS = { confirmar: 3 * 24 * 60 * 60 * 1000, senha: 60 * 60 * 1000, convite: 7 * 24 * 60 * 60 * 1000 };
const PAPEIS = ["admin", "funcionario", "somente_leitura"];
const HASH_FALSO = bcrypt.hashSync("comparacao-em-tempo-constante", 12);
const SENHA_MIN = 8;

const emailValido = e => typeof e === "string" && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
const senhaValida = s => typeof s === "string" && s.length >= SENHA_MIN && s.length <= 1024;

/* Colunas que o navegador pode ver (nunca o hash da senha). */
const PUBLICO = "u.id, u.empresa_id, u.nome, u.email, u.papel, u.dono_sistema, u.ativo, u.email_confirmado, u.criado";

function criarContas(banco) {
  const { q, um, transacao } = banco;

  /* Conta nova: cria a empresa, a pessoa como admin e guarda o plano escolhido (o cartão vem depois, no Mercado Pago). */
  async function cadastrar({ email, senha, nome, empresa, plano, termos }) {
    const e = email.trim().toLowerCase();
    return transacao(async t => {
      if (await t.um("select 1 from usuarios where email = $1", [e])) return null;
      const emp = await t.um("insert into empresas (nome) values ($1) returning id", [String(empresa || "").trim().slice(0, 120) || "Meu negócio"]);
      await t.q("insert into assinaturas (empresa_id, plano) values ($1, $2)", [emp.id, plano || "teste"]);
      return t.um(`insert into usuarios (empresa_id, nome, email, senha_hash, papel, termos_versao, termos_aceitos)
                   values ($1, $2, $3, $4, 'admin', $5, now())
                   returning id, empresa_id, email`, [emp.id, String(nome || "").trim().slice(0, 120) || null, e, await bcrypt.hash(senha, 12), termos]);
    });
  }

  const porEmail = email => um("select * from usuarios where email = $1", [String(email || "").trim().toLowerCase()]);
  const porId = id => um(`select ${PUBLICO} from usuarios u where u.id = $1`, [id]);

  /* Senha certa e conta ativa. Sem conta, compara com um hash falso para gastar o mesmo tempo. */
  async function senhaConfere(usuario, senha) {
    const ok = await bcrypt.compare(String(senha || ""), (usuario && usuario.senha_hash) || HASH_FALSO);
    return Boolean(usuario && usuario.ativo && usuario.senha_hash && ok);
  }

  async function abrirSessao(usuarioId) {
    const token = tokenAleatorio(32), csrf = tokenAleatorio(32), renovar = tokenAleatorio(48);
    await transacao(async t => {
      await t.q("delete from sessoes where usuario_id = $1 and expira <= now()", [usuarioId]);
      await t.q("insert into sessoes (usuario_id, token_hash, csrf_hash, expira) values ($1, $2, $3, $4)",
        [usuarioId, hash(token), hash(csrf), new Date(Date.now() + SESSAO_MS)]);
      await t.q("insert into renovacoes (usuario_id, token_hash, expira) values ($1, $2, $3)",
        [usuarioId, hash(renovar), new Date(Date.now() + RENOVACAO_MS)]);
    });
    return { token, csrf, renovar };
  }

  /* Pessoa da sessão, só se a sessão vale, a conta está ativa e a empresa também. */
  async function usuarioDaSessao(token) {
    if (!token || token.length > 200) return null;
    return um(`select ${PUBLICO}, s.csrf_hash from sessoes s
               join usuarios u on u.id = s.usuario_id join empresas e on e.id = u.empresa_id
               where s.token_hash = $1 and s.expira > now() and u.ativo and e.ativa`, [hash(token)]);
  }

  const csrfConfere = (usuario, csrf) => Boolean(usuario && csrf && iguais(usuario.csrf_hash, hash(csrf)));

  async function novoCsrf(token) {
    const csrf = tokenAleatorio(32);
    await q("update sessoes set csrf_hash = $2 where token_hash = $1", [hash(token), hash(csrf)]);
    return csrf;
  }

  /* Troca a renovação usada por uma nova (uso único) e abre outra sessão. */
  async function renovar(tokenRenovar) {
    if (!tokenRenovar || tokenRenovar.length > 200) return null;
    return transacao(async t => {
      const r = await t.um(`update renovacoes set revogado = now()
                            where token_hash = $1 and revogado is null and expira > now() returning usuario_id`, [hash(tokenRenovar)]);
      if (!r) return null;
      const u = await t.um(`select u.id from usuarios u join empresas e on e.id = u.empresa_id
                            where u.id = $1 and u.ativo and e.ativa`, [r.usuario_id]);
      if (!u) return null;
      const token = tokenAleatorio(32), csrf = tokenAleatorio(32), nova = tokenAleatorio(48);
      await t.q("insert into sessoes (usuario_id, token_hash, csrf_hash, expira) values ($1, $2, $3, $4)",
        [u.id, hash(token), hash(csrf), new Date(Date.now() + SESSAO_MS)]);
      await t.q("insert into renovacoes (usuario_id, token_hash, expira) values ($1, $2, $3)",
        [u.id, hash(nova), new Date(Date.now() + RENOVACAO_MS)]);
      return { token, csrf, renovar: nova, usuarioId: u.id };
    });
  }

  async function fecharSessao(token, tokenRenovar) {
    if (token) await q("delete from sessoes where token_hash = $1", [hash(token)]);
    if (tokenRenovar) await q("update renovacoes set revogado = now() where token_hash = $1 and revogado is null", [hash(tokenRenovar)]);
  }

  /* Derruba todas as sessões da pessoa (troca de senha, conta desativada). */
  async function derrubarSessoes(usuarioId, t = banco) {
    await t.q("delete from sessoes where usuario_id = $1", [usuarioId]);
    await t.q("update renovacoes set revogado = now() where usuario_id = $1 and revogado is null", [usuarioId]);
  }

  /* ---------- links por e-mail ---------- */
  async function criarLink(usuarioId, tipo) {
    const token = tokenAleatorio(32);
    await q("update links_email set usado = now() where usuario_id = $1 and tipo = $2 and usado is null", [usuarioId, tipo]);
    await q("insert into links_email (usuario_id, tipo, token_hash, expira) values ($1, $2, $3, $4)",
      [usuarioId, tipo, hash(token), new Date(Date.now() + LINK_MS[tipo])]);
    return token;
  }

  /* Gasta o link (uso único). Devolve o id da pessoa ou null. */
  async function usarLink(token, tipos, t = banco) {
    if (!token || String(token).length > 200) return null;
    const r = await t.um(`update links_email set usado = now()
                          where token_hash = $1 and tipo = any($2) and usado is null and expira > now() returning usuario_id, tipo`,
      [hash(token), tipos]);
    return r || null;
  }

  async function confirmarEmail(token) {
    const l = await usarLink(token, ["confirmar"]);
    if (!l) return null;
    await q("update usuarios set email_confirmado = coalesce(email_confirmado, now()), atualizado = now() where id = $1", [l.usuario_id]);
    return l.usuario_id;
  }

  /* Senha nova pelo link (esqueci a senha ou convite). Derruba as sessões antigas. */
  async function definirSenha(token, senha) {
    const senhaHash = await bcrypt.hash(senha, 12);
    return transacao(async t => {
      const l = await usarLink(token, ["senha", "convite"], t);
      if (!l) return null;
      await t.q(`update usuarios set senha_hash = $2, email_confirmado = coalesce(email_confirmado, now()), atualizado = now()
                 where id = $1`, [l.usuario_id, senhaHash]);
      await derrubarSessoes(l.usuario_id, t);
      return l.usuario_id;
    });
  }

  async function trocarSenha(usuarioId, senha) {
    await q("update usuarios set senha_hash = $2, atualizado = now() where id = $1", [usuarioId, await bcrypt.hash(senha, 12)]);
    await derrubarSessoes(usuarioId);
  }

  /* ---------- equipe da empresa ---------- */
  const equipe = empresaId => q(`select ${PUBLICO} from usuarios u where u.empresa_id = $1 order by u.criado`, [empresaId]).then(r => r.rows);

  async function convidar(empresaId, { email, nome, papel }) {
    const e = email.trim().toLowerCase();
    if (await um("select 1 from usuarios where email = $1", [e])) return null;
    return um(`insert into usuarios (empresa_id, nome, email, papel) values ($1, $2, $3, $4) returning id, email`,
      [empresaId, String(nome || "").trim().slice(0, 120) || null, e, papel]);
  }

  /* Muda papel ou ativa/desativa alguém da mesma empresa. Nunca deixa a empresa sem admin ativo. */
  async function mudarMembro(empresaId, id, { papel, ativo }) {
    return transacao(async t => {
      const m = await t.um("select id, papel, ativo from usuarios where id = $1 and empresa_id = $2 for update", [id, empresaId]);
      if (!m) return { erro: "nao_encontrado" };
      const novoPapel = papel === undefined ? m.papel : papel;
      const novoAtivo = ativo === undefined ? m.ativo : ativo;
      if (m.papel === "admin" && m.ativo && (novoPapel !== "admin" || !novoAtivo)) {
        const outros = await t.um("select count(*)::int n from usuarios where empresa_id = $1 and papel = 'admin' and ativo and id <> $2", [empresaId, id]);
        if (!outros.n) return { erro: "ultimo_admin" };
      }
      await t.q("update usuarios set papel = $3, ativo = $4, atualizado = now() where id = $1 and empresa_id = $2", [id, empresaId, novoPapel, novoAtivo]);
      if (!novoAtivo) await derrubarSessoes(id, t);
      return { ok: true };
    });
  }

  return {
    cadastrar, porEmail, porId, senhaConfere, abrirSessao, usuarioDaSessao, csrfConfere, novoCsrf,
    renovar, fecharSessao, derrubarSessoes, criarLink, confirmarEmail, definirSenha, trocarSenha,
    equipe, convidar, mudarMembro,
  };
}

module.exports = { criarContas, PAPEIS, SENHA_MIN, SESSAO_MS, RENOVACAO_MS, emailValido, senhaValida };

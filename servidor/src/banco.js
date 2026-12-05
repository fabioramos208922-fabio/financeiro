/* Conexão com o PostgreSQL e as migrações (arquivos banco/NNN-*.sql, aplicados em ordem, uma vez). */
const fs = require("node:fs");
const path = require("node:path");
const { Pool } = require("pg");

function criarBanco(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("Defina DATABASE_URL.");
  const pool = new Pool({ connectionString: url, max: 10 });
  const q = (sql, params) => pool.query(sql, params);
  const um = async (sql, params) => (await pool.query(sql, params)).rows[0] || null;

  /* Roda fn(cliente) numa transação: tudo grava junto ou nada grava. */
  async function transacao(fn) {
    const c = await pool.connect();
    try {
      await c.query("begin");
      const r = await fn({ q: (s, p) => c.query(s, p), um: async (s, p) => (await c.query(s, p)).rows[0] || null });
      await c.query("commit");
      return r;
    } catch (e) {
      await c.query("rollback").catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }

  async function migrar(pasta = path.join(__dirname, "..", "banco")) {
    await q("create table if not exists migracoes (nome text primary key, aplicada timestamptz not null default now())");
    const feitas = new Set((await q("select nome from migracoes")).rows.map(r => r.nome));
    const arquivos = fs.readdirSync(pasta).filter(f => /^\d{3}-.+\.sql$/.test(f)).sort();
    const novas = [];
    for (const f of arquivos) {
      if (feitas.has(f)) continue;
      const sql = fs.readFileSync(path.join(pasta, f), "utf8");
      await transacao(async t => { await t.q(sql); await t.q("insert into migracoes (nome) values ($1)", [f]); });
      novas.push(f);
    }
    return novas;
  }

  return { pool, q, um, transacao, migrar, fechar: () => pool.end() };
}

module.exports = { criarBanco };

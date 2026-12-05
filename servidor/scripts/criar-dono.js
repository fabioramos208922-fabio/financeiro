/* Dá acesso de administrador do Ankorix (painel com todas as empresas) a uma conta que já existe.
   Uso: DATABASE_URL=... node scripts/criar-dono.js email@exemplo.com
   A pessoa precisa ter criado a conta pelo site antes. Depois, o próprio painel dá acesso a outros. */
const { criarBanco } = require("../src/banco");

(async () => {
  const email = String(process.argv[2] || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Uso: node scripts/criar-dono.js email@exemplo.com");
  const banco = criarBanco();
  try {
    const r = await banco.q("update usuarios set dono_sistema = true, atualizado = now() where email = $1 returning id", [email]);
    if (!r.rowCount) throw new Error("Não achei conta com esse e-mail. Crie a conta pelo site primeiro.");
    await banco.q("insert into auditoria (usuario_id, acao, entidade, entidade_id, detalhes) values ($1::uuid, 'admin_dado', 'usuario', $1::text, $2)",
      [r.rows[0].id, JSON.stringify({ origem: "scripts/criar-dono.js" })]);
    console.log("Pronto: " + email + " agora é administrador do Ankorix.");
  } finally { await banco.fechar(); }
})().catch(e => { console.error(e.message); process.exit(1); });

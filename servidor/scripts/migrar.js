/* Aplica as migrações do banco (banco/NNN-*.sql). Uso: DATABASE_URL=... node scripts/migrar.js */
const { criarBanco } = require("../src/banco");

(async () => {
  const banco = criarBanco();
  try {
    const novas = await banco.migrar();
    console.log(novas.length ? "Aplicadas: " + novas.join(", ") : "Banco já estava em dia.");
  } finally { await banco.fechar(); }
})().catch(e => { console.error(e.message); process.exit(1); });

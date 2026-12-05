/* Log em JSON, uma linha por evento, sem segredos (o Docker guarda e gira os arquivos). */
const { semSegredos } = require("./seguranca");

function log(nivel, evento, dados = {}) {
  if (process.env.LOG_SILENCIOSO === "1") return;
  const linha = JSON.stringify({ quando: new Date().toISOString(), nivel, evento, ...semSegredos(dados) });
  (nivel === "error" ? console.error : console.log)(linha);
}

module.exports = { log };

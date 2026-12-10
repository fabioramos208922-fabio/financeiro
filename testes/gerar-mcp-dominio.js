/* Junta as regras do app (js/dominio) num módulo só para o servidor MCP (supabase/functions/mcp/dominio.js).
   Assim o MCP calcula saldo, projeção e resultado exatamente como o site.
   Rodar depois de mexer em js/dominio: node testes/gerar-mcp-dominio.js (um teste confere se está em dia). */
const fs = require("fs"), path = require("path");
const ARQUIVOS = ["constantes", "datas", "valores", "calculos", "personalizadas", "gestao"];
const EXPORTA = ["FORMAS", "CATS", "CUSTO_VAR", "addDays", "addMonths", "monthKey", "endOfMonth", "wd", "arred", "norm",
  "signed", "soma", "saldoRealizado", "inicioDoSaldo", "mediaVendas", "ritmoCaixa", "atrasadosReceber", "serie", "analisa", "resumoMes", "resumoItens",
  "aplicarPersonalizadas", "saldoContatos", "telefoneWhats", "impostoEstimado", "itensResultado"];

function gerar() {
  const pasta = path.join(__dirname, "..", "js", "dominio");
  const corpo = ARQUIVOS.map(n => `/* ---- js/dominio/${n}.js ---- */\n` + fs.readFileSync(path.join(pasta, n + ".js"), "utf8").replace(/\r\n/g, "\n")).join("\n");
  return `// GERADO por testes/gerar-mcp-dominio.js a partir de js/dominio. Não edite aqui: edite js/dominio e rode o script.
// deno-lint-ignore-file
const D = (function () {
${corpo}
return { ${EXPORTA.join(", ")} };
})();
export const { ${EXPORTA.join(", ")} } = D;
`;
}

const destino = path.join(__dirname, "..", "supabase", "functions", "mcp", "dominio.js");
if (require.main === module) {
  fs.writeFileSync(destino, gerar());
  console.log("supabase/functions/mcp/dominio.js atualizado");
}
module.exports = { gerar, destino };

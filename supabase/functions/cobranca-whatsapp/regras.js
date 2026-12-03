/* Regras da cobrança automática: quem recebe mensagem hoje e o texto dela.
   Funções puras, usadas em dois lugares:
   - na rotina diária do Supabase (index.ts), que envia de verdade;
   - no site (js/telas/cobranca.js), para mostrar "se fosse hoje, mandaria para...".

   Configuração (cfg.cobrancaAuto):
     ligado     true/false
     diasAntes  avisa N dias antes do vencimento (0 = não avisa antes)
     noDia      avisa no dia do vencimento
     atraso     cobra atrasados a cada N dias (0 = não cobra atrasados)
     pix        chave Pix opcional, vai no fim da mensagem
   Contato com semCobranca = true nunca recebe mensagem automática. */

export const PADRAO_COBRANCA = { ligado: false, diasAntes: 3, noDia: true, atraso: 3, pix: "" };
/* Depois disso o atrasado para de receber mensagem automática (vira conversa, não lembrete). */
export const LIMITE_ATRASO = 30;

const DIA = 86400000;
const emData = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
export const diasEntre = (de, ate) => Math.round((emData(ate) - emData(de)) / DIA);
export const somaDias = (iso, n) => new Date(emData(iso) + n * DIA).toISOString().slice(0, 10);

/* Data de hoje no horário de Brasília, como "AAAA-MM-DD". */
export function hojeBrasil(agora = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(agora);
}

/* Só dígitos com o 55 do Brasil. Devolve "" se não parecer um telefone com DDD. */
export function telefoneWhats(tel) {
  const n = String(tel || "").replace(/\D/g, "").replace(/^0+/, "");
  if (n.length === 10 || n.length === 11) return "55" + n;
  return /^55\d{10,11}$/.test(n) ? n : "";
}

const reais = v => "R$ " + v.toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const dataBR = iso => iso.slice(8, 10) + "/" + iso.slice(5, 7);
const centavos = v => Math.round(v * 100);

/* Por que este item dispara mensagem hoje (ou null). */
function motivoDoItem(l, hoje, o) {
  const d = diasEntre(hoje, l.data);              // positivo: falta; negativo: atrasado
  if (d > 0) return o.diasAntes > 0 && d === o.diasAntes ? "antes" : null;
  if (d === 0) return o.noDia ? "hoje" : null;
  const atraso = -d;
  return o.atraso > 0 && atraso <= LIMITE_ATRASO && atraso % o.atraso === 0 ? "atrasado" : null;
}

/* Lista de cobranças de hoje: uma por contato, com tudo o que ele deve até a data do aviso. */
export function escolherCobrancas(itens, contatos, config, hoje) {
  const o = { ...PADRAO_COBRANCA, ...(config || {}) };
  if (!o.ligado) return [];
  const limite = somaDias(hoje, Math.max(0, o.diasAntes));
  const saida = [];
  for (const c of contatos || []) {
    if (c.semCobranca) continue;
    const tel = telefoneWhats(c.tel);
    if (!tel) continue;
    const abertos = (itens || [])
      .filter(l => l.contatoId === c.id && l.tipo === "entrada" && l.status === "previsto" && l.valor > 0 && l.data <= limite)
      .sort((a, b) => a.data.localeCompare(b.data));
    if (!abertos.length) continue;
    const motivos = abertos.map(l => motivoDoItem(l, hoje, o)).filter(Boolean);
    if (!motivos.length) continue;
    // o mais urgente manda no tom da mensagem
    const motivo = ["atrasado", "hoje", "antes"].find(m => motivos.includes(m));
    const total = abertos.reduce((a, l) => a + centavos(l.valor), 0) / 100;
    // no lembrete antes, a data que vence (a que disparou o aviso)
    const vence = motivo === "antes" ? abertos.find(l => diasEntre(hoje, l.data) === o.diasAntes).data : null;
    saida.push({ contato: c, tel, abertos, motivo, total, vence, faltam: vence ? o.diasAntes : 0 });
  }
  return saida;
}

function linhaItem(l, hoje) {
  const quando = l.data < hoje ? `venceu em ${dataBR(l.data)}` : l.data === hoje ? "vence hoje" : `vence em ${dataBR(l.data)}`;
  return `${l.desc || "Compra"}: ${reais(l.valor)} (${quando})`;
}

/* Primeira frase da mensagem, conforme o motivo. */
function abertura(cob, empresa) {
  const com = `com ${empresa || "a gente"}`;
  if (cob.motivo === "antes") {
    const prazo = cob.faltam === 1 ? "amanhã" : `daqui a ${cob.faltam} dias`;
    return `Passando para avisar que o seu pagamento ${com} vence ${prazo}, no dia ${dataBR(cob.vence)}. Você tem até essa data para pagar:`;
  }
  if (cob.motivo === "hoje") return `Passando para avisar que o seu pagamento ${com} vence hoje:`;
  return `Passando para lembrar do valor em aberto ${com}, que já venceu:`;
}

/* Texto livre (Z-API e parecidos). */
export function textoCobranca(cob, empresa, config, hoje) {
  const o = { ...PADRAO_COBRANCA, ...(config || {}) };
  const linhas = cob.abertos.map(l => "• " + linhaItem(l, hoje));
  return `Olá, ${cob.contato.nome}! ${abertura(cob, empresa)}\n`
    + linhas.join("\n")
    + `\nTotal: ${reais(cob.total)}.`
    + (o.pix ? `\nPix: ${o.pix}` : "")
    + `\nSe já pagou, pode desconsiderar. Qualquer dúvida, é só responder. Obrigado!`;
}

/* Variáveis do modelo aprovado na Meta, na ordem {{1}} a {{5}}.
   A Meta não aceita quebra de linha dentro das variáveis, por isso os itens vão separados por "; ". */
export function partesModelo(cob, empresa, config, hoje) {
  const o = { ...PADRAO_COBRANCA, ...(config || {}) };
  const limpa = t => String(t).replace(/\s+/g, " ").trim() || "-";
  return [
    limpa(cob.contato.nome),
    limpa(empresa || "a gente"),
    limpa(cob.abertos.map(l => linhaItem(l, hoje)).join("; ")),
    limpa(reais(cob.total)),
    limpa(o.pix ? "Pix: " + o.pix : "Se já pagou, pode desconsiderar"),
  ];
}

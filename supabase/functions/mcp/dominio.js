// GERADO por testes/gerar-mcp-dominio.js a partir de js/dominio. Não edite aqui: edite js/dominio e rode o script.
// deno-lint-ignore-file
const D = (function () {
/* ---- js/dominio/constantes.js ---- */
/* Formas de recebimento, categorias de despesa e suas cores. */
const FORMAS = {
  dinheiro: "Dinheiro",
  debito: "Cartão de débito",
  credito: "Cartão de crédito",
  pix: "Pix",
  transferencia: "Transferência",
  fiado: "Recebimento anterior (fiado)",
  outra: "Outra entrada",
};
const CATS = {
  fixa: "Despesa fixa",
  variavel: "Despesa variável",
  fornecedor: "Materiais / fornecedor",
  imposto: "Imposto",
  manutencao: "Manutenção",
  financeira: "Despesa financeira",
  retirada: "Retirada do dono",
};
/* Categorias descontadas para chegar à margem de contribuição. */
const CUSTO_VAR = ["variavel", "fornecedor", "imposto"];
/* Contas que se paga uma vez por mês: na estimativa, o que já foi pago neste mês não se repete nele. */
const CATS_MENSAIS = ["fixa", "imposto"];
/* Formas que entram na média de vendas por dia da semana. */
const FORMAS_A_VISTA = ["dinheiro", "pix", "debito"];

const COR_NEUTRA = "#7b8794";
const COR_CAT = {
  fixa: "#5a6ff0", variavel: "#e39a2d", fornecedor: "#9b5de5", imposto: "#a0674b",
  manutencao: "#1f9e9a", financeira: "#d9534f", retirada: COR_NEUTRA,
};
const COR_FORMA = {
  dinheiro: "#2e9e63", pix: "#17b3a3", debito: "#3d7be0", credito: "#6a5ae0",
  transferencia: "#5b8c3a", fiado: "#d08a1e", outra: COR_NEUTRA,
};

/* ---- js/dominio/datas.js ---- */
/* Datas são sempre texto ISO (AAAA-MM-DD), o que permite comparar com < e >. */
function pad(n) { return String(n).padStart(2, "0"); }

function isoDate(d) {
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

function partes(iso) { return iso.split("-").map(Number); }

function addDays(iso, n) {
  const [y, m, d] = partes(iso);
  return isoDate(new Date(y, m - 1, d + n));
}

/* Soma meses; dia 31 vira o último dia quando o mês é mais curto. */
function addMonths(iso, n) {
  const [y, m, d] = partes(iso);
  const ultimoDia = new Date(y, m + n, 0).getDate();
  return isoDate(new Date(y, m - 1 + n, Math.min(d, ultimoDia)));
}

function monthKey(iso) { return iso.slice(0, 7); }

function mesAnt(mk) {
  const [y, m] = partes(mk);
  return monthKey(isoDate(new Date(y, m - 2, 1)));
}

function endOfMonth(iso) {
  const [y, m] = partes(iso);
  return isoDate(new Date(y, m, 0));
}

function diaDoMes(iso) { return Number(iso.slice(8, 10)); }

/* Dia da semana: 0 = domingo. Meio-dia evita problemas de fuso. */
function wd(iso) { return new Date(iso + "T12:00:00").getDay(); }

/* Aceita 20260131, 2026-01-31, 31/01/2026 e 31/01/26. Devolve null se a data não existir. */
function parseDateAny(texto) {
  const s = String(texto || "").trim();
  let y, m, d;
  let r = s.match(/^(\d{4})(\d{2})(\d{2})/) || s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (r) {
    [, y, m, d] = r;
  } else {
    r = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})(?!\d)/);
    if (!r) return null;
    [, d, m, y] = r;
    if (y.length === 2) y = "20" + y;
  }
  const iso = y + "-" + pad(Number(m)) + "-" + pad(Number(d));
  return isoDate(new Date(Number(y), Number(m) - 1, Number(d))) === iso ? iso : null;
}

/* ---- js/dominio/valores.js ---- */
/* Conversão e arredondamento de valores e normalização de texto. */
function arred(v) { return Math.round(v * 100) / 100; }

/* Lê valores como "1.234,56", "-R$ 10", "(50,00)", "10,00-" e "10,00 D". */
function parseBR(texto) {
  if (typeof texto === "number") return texto;
  let s = String(texto || "").trim().replace(/−/g, "-").replace(/[R$\s]/g, "");
  if (!s) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  const sufixo = s.match(/^(.*\d)([CD])$/i);
  if (sufixo) {
    s = sufixo[1];
    if (sufixo[2].toUpperCase() === "D" && !s.startsWith("-")) neg = true;
  }
  if (s.endsWith("-")) { neg = true; s = s.slice(0, -1); }
  if (s.startsWith("-")) { neg = !neg; s = s.slice(1); }
  else if (s.startsWith("+")) s = s.slice(1);

  const virgula = s.lastIndexOf(","), ponto = s.lastIndexOf(".");
  if (virgula > ponto) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (ponto > virgula && virgula >= 0) {
    s = s.replace(/,/g, "");
  } else if (ponto >= 0) {
    // só pontos: "1.234" é milhar, "12.50" é decimal
    const grupos = s.split(".");
    if (grupos.length > 2 || grupos[1].length === 3) s = s.replace(/\./g, "");
  }
  const v = parseFloat(s);
  return isNaN(v) ? NaN : neg ? -v : v;
}

/* Maiúsculas e sem acentos. */
function norm(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
}

/* Só as palavras com mais de uma letra: "Pix João e Silva 12" -> PIX, JOAO, SILVA. */
function palavras(s) {
  return norm(s).replace(/[^A-Z ]/g, " ").split(/\s+/).filter(w => w.length > 1);
}

function ruleKey(desc) { return palavras(desc).slice(0, 4).join(" "); }

/* ---- js/dominio/calculos.js ---- */
/* Saldo, projeção e resultado do mês. Funções puras: não acessam a tela nem o armazenamento. */
function signed(l) { return l.tipo === "entrada" ? l.valor : -l.valor; }

function soma(itens) { return itens.reduce((total, l) => total + l.valor, 0); }

/* Quem nunca informou o saldo inicial começa com R$ 0 na data do primeiro uso. Nesse caso o saldo
   conta desde o lançamento mais antigo, para nada do que foi lançado ou importado ficar de fora. */
const saldoAutomatico = cfg => !cfg.saldoDefinido && !(Number(cfg.saldoInicial) || 0);
function inicioDoSaldo(itens, cfg) {
  if (!saldoAutomatico(cfg)) return cfg.saldoData;
  return itens.reduce((d, l) => (l.status === "realizado" && l.data < d ? l.data : d), cfg.saldoData);
}

/* Saldo realizado no fim do dia `ate`. */
function saldoRealizado(itens, cfg, ate) {
  let s = Number(cfg.saldoInicial) || 0;
  for (const l of itens) {
    if (l.status === "realizado" && l.data >= cfg.saldoData && l.data <= ate) s += signed(l);
  }
  return arred(s);
}

/* Recebimento de algo que já estava lançado como "a receber" (fiado, conta de cliente):
   não é venda do dia. Os próximos desses já entram na projeção pelo "a receber". */
const eraAReceber = l => !!(l.baixa || l.contatoId);

/* Média de vendas à vista por dia da semana nas últimas 4 semanas.
   Divide pelas vezes que cada dia da semana aconteceu desde o primeiro lançamento: quem
   começou há 1 semana não tem a média dividida por 4. Dia da semana que ainda não
   aconteceu usa a média geral dos dias que já aconteceram. */
function mediaVendas(itens, hoje) {
  const total = [0, 0, 0, 0, 0, 0, 0], vezes = [0, 0, 0, 0, 0, 0, 0];
  let primeiro = null;
  for (const l of itens) if (l.status === "realizado" && l.data < hoje && (!primeiro || l.data < primeiro)) primeiro = l.data;
  if (!primeiro) return total;
  const ini = addDays(hoje, -28), comeco = primeiro > ini ? primeiro : ini;
  for (let d = comeco; d < hoje; d = addDays(d, 1)) vezes[wd(d)]++;
  for (const l of itens) {
    if (l.status === "realizado" && l.tipo === "entrada" && FORMAS_A_VISTA.includes(l.forma) && !eraAReceber(l)
        && l.data >= comeco && l.data < hoje) total[wd(l.data)] += l.valor;
  }
  const dias = vezes.reduce((a, b) => a + b, 0), geral = dias ? total.reduce((a, b) => a + b, 0) / dias : 0;
  return total.map((v, i) => arred(vezes[i] ? v / vezes[i] : geral));
}

/* A receber que já venceu e não foi pago: fica fora da projeção (pode não entrar). */
function atrasadosReceber(itens, hoje) {
  return itens.filter(l => l.status === "previsto" && l.tipo === "entrada" && l.data < hoje);
}

/* Entradas por dia completo do mês (hoje só conta quando é dia 1º). */
function mediaEntradasDia(itens, hoje) {
  const dia = diaDoMes(hoje);
  const doMes = itens.filter(l => l.status === "realizado" && l.tipo === "entrada"
    && monthKey(l.data) === monthKey(hoje) && (dia === 1 ? l.data <= hoje : l.data < hoje));
  return soma(doMes) / Math.max(1, dia - 1);
}

/* O que ainda vai mexer no caixa, sempre a partir de lançamentos: [{ d: dia em que conta, l: lançamento }].
   Conta a pagar vencida conta hoje (ainda precisa ser paga); valor a receber vencido fica
   de fora (ver atrasadosReceber). */
function movimentosFuturos(itens, cfg, hoje) {
  return itens
    .filter(l => l.status === "previsto" ? !(l.tipo === "entrada" && l.data < hoje) : l.data > hoje && l.data >= cfg.saldoData)
    .map(l => ({ d: l.data < hoje ? hoje : l.data, l }));
}

/* Ritmo do caixa: quanto entra e sai por dia, pelo que já aconteceu neste mês (dias completos, sem hoje).
   No começo do mês olha os últimos 7 dias. e = entra, s = sai, f = contas mensais (fixas e imposto) dos
   últimos 30 dias, por dia. null = menos de 5 dias de histórico: ainda não dá para estimar. */
const DIAS_MINIMOS_RITMO = 5;
function ritmoCaixa(itens, hoje) {
  const feitos = itens.filter(l => l.status === "realizado" && l.data < hoje);
  if (!feitos.length) return null;
  const primeiro = feitos.reduce((d, l) => (l.data < d ? l.data : d), hoje);
  const mes = monthKey(hoje) + "-01", semana = addDays(hoje, -7);
  let de = mes < semana ? mes : semana;
  if (primeiro > de) de = primeiro;
  let dias = 0;
  for (let d = de; d < hoje; d = addDays(d, 1)) dias++;
  if (dias < DIAS_MINIMOS_RITMO) return null;
  const mensal = l => l.tipo === "saida" && CATS_MENSAIS.includes(l.cat);
  const doPeriodo = feitos.filter(l => l.data >= de && !mensal(l)), ha30 = addDays(hoje, -30);
  return {
    e: soma(doPeriodo.filter(l => l.tipo === "entrada")) / dias,
    s: soma(doPeriodo.filter(l => l.tipo === "saida")) / dias,
    f: soma(feitos.filter(l => l.data >= ha30 && mensal(l))) / 30,
    de, ate: addDays(hoje, -1), dias,
  };
}

/* Quanto o ritmo acrescenta em cada dia futuro do mês mk, além do que já está lançado: { e, s }.
   O que está a receber ou a pagar conta como parte do ritmo, para nada somar em dobro. */
function estimativaDoMes(futuros, ritmo, hoje, mk) {
  const atual = mk === monthKey(hoje), dias = atual ? diasNoMes(mk) - diaDoMes(hoje) : diasNoMes(mk);
  if (dias <= 0) return { e: 0, s: 0 };
  const lancado = { entrada: 0, saida: 0 };
  for (const { d, l } of futuros) {
    if (d <= hoje || monthKey(d) !== mk) continue;
    if (atual && l.tipo === "saida" && CATS_MENSAIS.includes(l.cat)) continue; // conta mensal soma à parte
    lancado[l.tipo] += l.valor;
  }
  return {
    e: Math.max(0, ritmo.e * dias - lancado.entrada) / dias,
    s: Math.max(0, (ritmo.s + (atual ? 0 : ritmo.f)) * dias - lancado.saida) / dias,
  };
}

/* Série diária de inicio a fim: v = saldo no fim do dia, e = entra, s = sai (lançados),
   re e rs = o que o ritmo acrescenta de entrada e de saída.
   Antes de hoje: realizado. De hoje em diante: saldo de hoje + a receber − a pagar, dia a dia,
   mais a estimativa pelo ritmo (ver ritmoCaixa); ritmo null = só o que está lançado. */
function serie(itens, cfg, hoje, inicio, fim, ritmo) {
  const feitos = itens
    .filter(l => l.status === "realizado" && l.data >= cfg.saldoData && l.data <= hoje)
    .map(l => ({ d: l.data, l }));
  const dias = new Map(), futuros = movimentosFuturos(itens, cfg, hoje), porMes = new Map(), nada = { e: 0, s: 0 };
  let saldo = Number(cfg.saldoInicial) || 0;
  for (const { d, l } of feitos.concat(futuros)) {
    if (d < inicio) { saldo += signed(l); continue; }
    const x = dias.get(d) || { e: 0, s: 0 };
    x[l.tipo === "entrada" ? "e" : "s"] += l.valor;
    dias.set(d, x);
  }
  const estimado = d => {
    if (!ritmo || d <= hoje) return nada;
    const mk = monthKey(d);
    if (!porMes.has(mk)) porMes.set(mk, estimativaDoMes(futuros, ritmo, hoje, mk));
    return porMes.get(mk);
  };
  const out = [];
  for (let d = inicio; d <= fim; d = addDays(d, 1)) {
    const { e, s } = dias.get(d) || nada, r = estimado(d);
    saldo += e + r.e - s - r.s;
    out.push({ d, v: d < hoje && d < cfg.saldoData ? null : arred(saldo), e: arred(e), s: arred(s), re: r.e, rs: r.s, proj: d > hoje });
  }
  return out;
}

function analisa(ser) {
  let min = null, primeiroNeg = null;
  for (const p of ser) {
    if (p.v === null) continue;
    if (min === null || p.v < min.v) min = p;
    if (p.v < 0 && !primeiroNeg) primeiroNeg = p;
  }
  return { min, primeiroNeg, fim: ser[ser.length - 1] };
}

function resumoMes(itens, mk) { return resumoItens(itens.filter(l => monthKey(l.data) === mk)); }

function resumoItens(itens) {
  const r = { entradas: 0, saidas: 0, porForma: {}, porCat: {}, prevEntrada: 0, prevSaida: 0 };
  for (const l of itens) {
    const entrada = l.tipo === "entrada";
    if (l.status === "previsto") {
      r[entrada ? "prevEntrada" : "prevSaida"] += l.valor;
      continue;
    }
    r[entrada ? "entradas" : "saidas"] += l.valor;
    const grupo = entrada ? r.porForma : r.porCat;
    const k = entrada ? l.forma || "outra" : l.cat || "variavel";
    grupo[k] = (grupo[k] || 0) + l.valor;
  }
  r.resultado = r.entradas - r.saidas;
  r.custoVar = CUSTO_VAR.reduce((a, k) => a + (r.porCat[k] || 0), 0);
  r.margem = r.entradas - r.custoVar;
  return r;
}

/* ---- js/dominio/personalizadas.js ---- */
/* Formas de recebimento e categorias escritas pela pessoa.
   Ficam em cfg.personalizadas e são somadas a FORMAS e CATS enquanto esses dados estão na tela. */
const PREFIXO_PERS = "p_";

/* Nome curto e sem caracteres que quebrariam o HTML. */
function nomeLimpo(s) { return String(s || "").replace(/[<>&"'`]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40); }

function lerPersonalizadas(lista) {
  const ids = new Set();
  return (Array.isArray(lista) ? lista : [])
    .map(p => ({ id: String((p && p.id) || ""), tipo: p && p.tipo === "saida" ? "saida" : "entrada", nome: nomeLimpo(p && p.nome) }))
    .filter(p => /^p_[a-z0-9]+$/i.test(p.id) && p.nome && !ids.has(p.id) && ids.add(p.id));
}

/* Só as que vêm com o aplicativo. */
function semPersonalizadas(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([k]) => !k.startsWith(PREFIXO_PERS)));
}

function comPersonalizadas(obj, tipo, lista) {
  const r = semPersonalizadas(obj);
  for (const p of lerPersonalizadas(lista)) if (p.tipo === tipo) r[p.id] = p.nome;
  return r;
}

function aplicarPersonalizadas(lista) {
  for (const [obj, tipo] of [[FORMAS, "entrada"], [CATS, "saida"]]) {
    const novo = comPersonalizadas(obj, tipo, lista);
    for (const k of Object.keys(obj)) delete obj[k];
    Object.assign(obj, novo);
  }
}

/* ---- js/dominio/gestao.js ---- */
/* Contatos, metas, parcelas, relatório anual e backup. Funções puras. */

/* ---------- contatos ---------- */
/* Quanto cada contato deve (receber) e quanto se deve a ele (pagar). */
function saldoContatos(itens, hoje) {
  const mapa = {};
  for (const l of itens) {
    if (!l.contatoId) continue;
    const c = mapa[l.contatoId] = mapa[l.contatoId] || { receber: 0, pagar: 0, atrasado: 0, movimentado: 0, ultimo: "" };
    if (l.status === "previsto") {
      c[l.tipo === "entrada" ? "receber" : "pagar"] += l.valor;
      if (l.tipo === "entrada" && l.data < hoje) c.atrasado += l.valor;
    } else {
      c.movimentado += l.valor;
      if (l.data > c.ultimo) c.ultimo = l.data;
    }
  }
  return mapa;
}

/* Só dígitos com o 55 do Brasil. Devolve "" se não parecer um telefone com DDD. */
function telefoneWhats(tel) {
  const n = String(tel || "").replace(/\D/g, "").replace(/^0+/, "");
  if (n.length === 10 || n.length === 11) return "55" + n;
  return /^55\d{10,11}$/.test(n) ? n : "";
}

/* ---------- parcelas e repetição ---------- */
/* Divide sem perder centavos: 100 em 3x = 33,34 + 33,33 + 33,33. */
function dividirParcelas(valor, n) {
  const total = Math.round(valor * 100), base = Math.floor(total / n), sobra = total - base * n;
  return Array.from({ length: n }, (_, i) => (base + (i < sobra ? 1 : 0)) / 100);
}

/* codigo: "1" = uma vez; "m6" = 6 meses; "s4" = 4 semanas; "p3" = parcelado em 3x. */
function gerarRepeticoes(codigo, data, valor) {
  const tipo = codigo[0], n = Number(codigo.slice(1));
  if (!"msp".includes(tipo) || !n) return [{ data, valor }];
  const valores = tipo === "p" ? dividirParcelas(valor, n) : Array(n).fill(valor);
  return valores.map((v, i) => ({
    data: tipo === "s" ? addDays(data, 7 * i) : addMonths(data, i),
    valor: v,
    parcela: tipo === "p" ? `${i + 1}/${n}` : undefined,
  })).filter(x => x.valor > 0);
}

/* Parcelamento completo.
   o = { valor, modo: "total" | "parcela", n, entrada, juros (% ao mês), intervalo: "m" | "q" | "s", data, primeira }
   modo "total": o valor é o preço total; tira a entrada e divide o resto (com juros, parcela fixa pela tabela Price).
   modo "parcela": o valor já é o de cada parcela.
   A entrada fica na data do lançamento; as parcelas começam em "primeira".
   Devolve { lista: [{ data, valor, parcela }], total, parcela, juros } ou { erro }. */
const MAX_PARCELAS = 120;
function planoParcelas(o) {
  const n = Math.round(Number(o.n));
  if (!(n >= 1 && n <= MAX_PARCELAS)) return { erro: `Escolha de 1 a ${MAX_PARCELAS} parcelas.` };
  const valor = arred(Math.abs(Number(o.valor) || 0)), entrada = arred(Math.max(0, Number(o.entrada) || 0));
  const taxa = Math.max(0, Number(o.juros) || 0) / 100;
  if (!valor) return { erro: "Digite o valor." };
  if (taxa > 0.5) return { erro: "Juros muito altos: confira a taxa ao mês." };
  let parcelas;
  if (o.modo === "parcela") parcelas = Array(n).fill(valor);
  else {
    const financiado = arred(valor - entrada);
    if (financiado <= 0) return { erro: "A entrada precisa ser menor que o valor total." };
    parcelas = taxa > 0
      ? Array(n).fill(arred(financiado * taxa / (1 - Math.pow(1 + taxa, -n))))
      : dividirParcelas(financiado, n);
  }
  const primeira = o.primeira || o.data;
  const quando = k => o.intervalo === "s" ? addDays(primeira, 7 * k) : o.intervalo === "q" ? addDays(primeira, 15 * k) : addMonths(primeira, k);
  const lista = entrada > 0 ? [{ data: o.data, valor: entrada, parcela: "entrada" }] : [];
  parcelas.forEach((v, k) => lista.push({ data: quando(k), valor: v, parcela: `${k + 1}/${n}` }));
  const total = arred(lista.reduce((s, x) => s + x.valor, 0));
  const semJuros = o.modo === "parcela" ? total : valor;
  return { lista, total, parcela: parcelas[0], juros: arred(Math.max(0, total - semJuros)) };
}

/* Separa um previsto em parte paga e restante. */
function dividirBaixa(l, valor, hoje, novoId) {
  return {
    feito: { ...l, id: novoId, valor: arred(valor), status: "realizado", data: hoje, baixa: true },
    resto: { ...l, valor: arred(l.valor - valor) },
  };
}

/* ---------- metas e saúde do caixa ---------- */
function diasNoMes(mk) { return diaDoMes(endOfMonth(mk + "-01")); }

/* estimado: quanto o ritmo do caixa ainda deve somar ou tirar até o fim do mês. */
function andamentoMetas(itens, metas, hoje, estimado = 0) {
  const mk = monthKey(hoje), r = resumoMes(itens, mk), dia = diaDoMes(hoje), dias = diasNoMes(mk);
  const prevCat = {};
  for (const l of itens) {
    if (l.status === "previsto" && l.tipo === "saida" && monthKey(l.data) === mk) {
      const k = l.cat || "variavel";
      prevCat[k] = (prevCat[k] || 0) + l.valor;
    }
  }
  // o que ainda falta até o fim do mês, com a mesma regra da projeção: conta vencida ainda será paga,
  // recebimento vencido fica de fora
  const falta = itens.filter(l => l.status === "previsto" && monthKey(l.data) <= mk);
  const aReceber = arred(soma(falta.filter(l => l.tipo === "entrada" && l.data >= hoje)));
  const aPagar = arred(soma(falta.filter(l => l.tipo === "saida")));
  const m = metas || {}, orc = m.orcamento || {};
  const fat = Number(m.faturamento) || 0;
  return {
    r, aReceber, aPagar,
    fecha: arred(r.resultado + aReceber - aPagar + estimado), // pode ser negativo
    ritmo: r.entradas / dia * dias,
    faltaPorDia: Math.max(0, fat - r.entradas) / (dias - dia + 1),
    orcamento: Object.keys(CATS).filter(k => orc[k] > 0).map(k => {
      const gasto = r.porCat[k] || 0, previsto = prevCat[k] || 0;
      return { k, limite: orc[k], gasto, previsto, estado: gasto > orc[k] ? "bad" : gasto + previsto > orc[k] ? "warn" : "ok" };
    }),
  };
}

/* Tudo o que não é custo variável nem retirada, inclusive categorias escritas pela pessoa. */
function custoFixo(r) { return arred(r.saidas - r.custoVar - (r.porCat.retirada || 0)); }

/* Quanto precisa entrar no mês para cobrir os custos fixos (sem a retirada do dono). */
function pontoEquilibrio(r) {
  if (r.entradas <= 0 || r.margem <= 0) return null;
  return custoFixo(r) / (r.margem / r.entradas);
}

/* Quantos dias o saldo aguenta pagando a média de saídas dos últimos 90 dias. */
function diasDeFolego(itens, saldo, hoje) {
  const ini = addDays(hoje, -90);
  const saidas = itens.filter(l => l.status === "realizado" && l.tipo === "saida" && l.data >= ini && l.data < hoje);
  if (!saidas.length) return null;
  const primeira = saidas.reduce((a, l) => (l.data < a ? l.data : a), hoje);
  const dias = Math.max(1, Math.round((new Date(hoje) - new Date(primeira)) / 864e5));
  return Math.max(0, Math.floor(saldo / (soma(saidas) / dias)));
}

/* ---------- relatório anual ---------- */
function resumoAno(itens, ano) {
  const meses = Array.from({ length: 12 }, (_, i) => {
    const mk = ano + "-" + pad(i + 1), r = resumoMes(itens, mk);
    return {
      mk, entradas: r.entradas, variaveis: r.custoVar, margem: r.margem, fixas: custoFixo(r),
      retirada: r.porCat.retirada || 0, saidas: r.saidas, resultado: r.resultado,
    };
  });
  const total = { mk: "total" };
  for (const k of ["entradas", "variaveis", "margem", "fixas", "retirada", "saidas", "resultado"]) {
    total[k] = arred(meses.reduce((a, m) => a + m[k], 0));
  }
  return { meses, total };
}

function campoCSV(v) {
  const s = typeof v === "number" ? v.toFixed(2).replace(".", ",") : String(v ?? "");
  return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function montarCSV(linhas) { return linhas.map(r => r.map(campoCSV).join(";")).join("\r\n"); }

/* ---------- backup ---------- */
const ehObjeto = o => !!o && typeof o === "object" && !Array.isArray(o);
const daLista = (lista, k) => typeof k === "string" && Object.hasOwn(lista, k);
const dataValida = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && parseDateAny(d) === d;

/* Confere o arquivo e monta dados limpos. Lança erro com mensagem para a pessoa. */
function lerBackup(texto) {
  let b;
  try { b = JSON.parse(texto); } catch (e) { throw new Error("Esse arquivo não é um backup válido."); }
  if (!ehObjeto(b) || b.app !== "caixacerto" || !ehObjeto(b.cfg) || !ehObjeto(b.months)) throw new Error("Esse arquivo não é um backup do Alívio.");
  if (!dataValida(b.cfg.saldoData)) throw new Error("O backup está sem a data do saldo inicial.");

  const personalizadas = lerPersonalizadas(b.cfg.personalizadas);
  const formas = comPersonalizadas(FORMAS, "entrada", personalizadas), cats = comPersonalizadas(CATS, "saida", personalizadas);
  const lista = x => (Array.isArray(x) ? x.filter(ehObjeto) : []);
  const numero = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const m = ehObjeto(b.cfg.metas) ? b.cfg.metas : {}, orcamento = {};
  for (const k of Object.keys(cats)) if (ehObjeto(m.orcamento) && numero(m.orcamento[k]) > 0) orcamento[k] = numero(m.orcamento[k]);
  const cfg = {
    nome: String(b.cfg.nome || "Meu negócio"),
    saldoInicial: numero(b.cfg.saldoInicial),
    saldoData: b.cfg.saldoData,
    ...(b.cfg.saldoDefinido === true ? { saldoDefinido: true } : {}),
    projRitmo: b.cfg.projRitmo !== false,
    regras: lista(b.cfg.regras)
      .filter(r => typeof r.k === "string" && (r.tipo === "entrada" ? daLista(formas, r.v) : r.tipo === "saida" && daLista(cats, r.v)))
      .map(r => ({ k: r.k, tipo: r.tipo, v: r.v })),
    personalizadas,
    contatos: lista(b.cfg.contatos).filter(c => c.id && c.nome).map(c => ({
      id: String(c.id), nome: String(c.nome), tipo: c.tipo === "fornecedor" ? "fornecedor" : "cliente",
      tel: String(c.tel || ""), obs: String(c.obs || ""),
    })),
    metas: { faturamento: numero(m.faturamento), lucro: numero(m.lucro), orcamento },
  };

  const months = {}, ids = new Set();
  let total = 0, ignorados = 0;
  for (const bruto of Object.values(b.months)) {
    for (const l of Array.isArray(bruto) ? bruto : []) {
      const ok = ehObjeto(l) && l.id && !ids.has(String(l.id)) && dataValida(l.data)
        && (l.tipo === "entrada" || l.tipo === "saida") && (l.status === "realizado" || l.status === "previsto")
        && Number.isFinite(l.valor) && l.valor > 0;
      if (!ok) { ignorados++; continue; }
      const n = { id: String(l.id), tipo: l.tipo, status: l.status, data: l.data, valor: l.valor, desc: String(l.desc || ""), origem: ["extrato", "crm"].includes(l.origem) ? l.origem : "manual", criado: numero(l.criado) };
      for (const k of ["fitid", "extratoDesc", "crmId", "contatoId", "grupo", "parcela"]) if (l[k]) n[k] = String(l[k]);
      if (l.tipo === "entrada") n.forma = daLista(formas, l.forma) ? l.forma : "outra";
      else n.cat = daLista(cats, l.cat) ? l.cat : "variavel";
      ids.add(n.id);
      (months[monthKey(n.data)] = months[monthKey(n.data)] || []).push(n);
      total++;
    }
  }
  return { cfg, months, total, ignorados };
}

/* ---------- demonstração ---------- */
/* Acrescenta contatos e metas aos dados fictícios. */
function enriquecerDemo(d) {
  const nomes = [["Seu João", "cliente"], ["Dona Cida", "cliente"], ["Marquinhos", "cliente"], ["Bar do Zé", "cliente"], ["Distribuidora Bom Preço", "fornecedor"], ["Hortifruti Chapada", "fornecedor"]];
  d.cfg.contatos = nomes.map(([nome, tipo], i) => ({ id: "c" + i, nome, tipo, tel: "", obs: "" }));
  for (const l of d.itens) {
    const c = d.cfg.contatos.find(x => l.desc.includes(x.nome));
    if (c) l.contatoId = c.id;
  }
  d.cfg.metas = { faturamento: 38000, lucro: 5000, orcamento: { fornecedor: 19000, fixa: 6500, variavel: 800, manutencao: 500 } };
  return d;
}

/* ---------- imposto (Simples Nacional ou MEI) ---------- */
/* Faturamento do mês: tudo o que entrou, menos "Outra entrada"
   (estorno, empréstimo, dinheiro do dono), que não é venda. */
const baseImposto = l => l.tipo === "entrada" && l.forma !== "outra";

/* Faturamento do mês mk: o que já entrou e, no mês atual, também o que ainda deve entrar
   (a receber no prazo + média de vendas dos dias que faltam). */
function faturamentoMes(itens, mk, hoje, med) {
  let real = 0, previsto = 0;
  for (const l of itens) {
    if (monthKey(l.data) !== mk || !baseImposto(l)) continue;
    if (l.status === "realizado") real += l.valor;
    else if (l.data >= hoje) previsto += l.valor;
  }
  if (med && mk === monthKey(hoje)) {
    for (let d = addDays(hoje, 1); d <= endOfMonth(hoje); d = addDays(d, 1)) previsto += med[wd(d)] || 0;
  }
  return { real: arred(real), previsto: arred(previsto), total: arred(real + previsto) };
}

/* Guia do DAS (Simples ou MEI) lançada ou importada do extrato. */
const ehDAS = l => l.tipo === "saida" && l.cat === "imposto" && /\b(DAS|SIMPLES|MEI)\b/.test(norm(l.desc || l.extratoDesc || ""));

/* Já existe um DAS lançado (pago ou a pagar) para esse vencimento? Aí o estimado sai. */
function dasLancado(itens, mesVenc) {
  return itens.some(l => ehDAS(l) && monthKey(l.data) === mesVenc);
}

/* Simples: porcentagem do faturamento. MEI: valor fixo por mês, vendendo ou não. */
function valorImposto(conf, faturamento) {
  return conf.regime === "mei" ? arred(Number(conf.valorMei) || 0) : arred(faturamento * (Number(conf.aliquota) || 0) / 100);
}
const impostoPronto = conf => !!(conf && conf.ligado && (conf.regime === "mei" ? conf.valorMei > 0 : conf.aliquota > 0));
const nomeDAS = conf => (conf.regime === "mei" ? "DAS MEI" : "DAS Simples Nacional");

/* DAS estimado do mês passado e deste mês, como contas "a pagar" que só existem na projeção.
   conf: { ligado, regime ("simples" ou "mei"), aliquota (%), valorMei, dia (vencimento, padrão 20) }. */
function impostoEstimado(itens, conf, hoje, med) {
  if (!impostoPronto(conf)) return [];
  const out = [], atual = monthKey(hoje);
  for (const mk of [monthKey(addMonths(atual + "-01", -1)), atual]) {
    const mesVenc = monthKey(addMonths(mk + "-01", 1));
    const venc = mesVenc + "-" + String(Math.min(conf.dia || 20, 28)).padStart(2, "0");
    if (venc < hoje || dasLancado(itens, mesVenc)) continue;
    const fat = faturamentoMes(itens, mk, hoje, med);
    const valor = valorImposto(conf, fat.total);
    if (valor <= 0) continue;
    out.push({ id: "das-" + mk, auto: true, tipo: "saida", status: "previsto", cat: "imposto", valor, data: venc,
      desc: `${nomeDAS(conf)} (estimado) ${mk.slice(5, 7)}/${mk.slice(0, 4)}`, mesRef: mk, fat });
  }
  return out;
}

/* Lançamentos para calcular o lucro: o imposto conta no mês em que se vendeu.
   - O DAS pago dia 20 de janeiro é o imposto de dezembro: vai para o fim de dezembro.
   - Mês sem DAS lançado ganha o DAS estimado (Simples: o que já entrou × alíquota; MEI: valor fixo).
   Só para lucro e resultado; saldo e projeção continuam pelo dia em que o dinheiro sai. */
function itensResultado(itens, conf, hoje, inicio) {
  if (!impostoPronto(conf)) return itens;
  const out = [], comReal = new Set();
  for (const l of itens) {
    if (!ehDAS(l)) { out.push(l); continue; }
    const comp = monthKey(addMonths(monthKey(l.data) + "-01", -1));
    comReal.add(comp);
    out.push({ ...l, status: "realizado", data: endOfMonth(comp + "-01"), dataPagamento: l.data });
  }
  const atual = monthKey(hoje), primeiro = monthKey(inicio || hoje);
  const meses = new Set(itens.filter(l => l.status === "realizado").map(l => monthKey(l.data)));
  for (const mk of [...meses].sort()) {
    if (mk < primeiro || mk > atual || comReal.has(mk)) continue;
    const valor = valorImposto(conf, faturamentoMes(itens, mk, hoje, null).real);
    if (valor <= 0) continue;
    out.push({ id: "das-res-" + mk, auto: true, tipo: "saida", status: "realizado", cat: "imposto", valor,
      data: mk === atual ? hoje : endOfMonth(mk + "-01"),
      desc: `${nomeDAS(conf)} (estimado) ${mk.slice(5, 7)}/${mk.slice(0, 4)}` });
  }
  return out;
}

/* MEI: quanto já faturou no ano e quanto falta para o limite. */
function limiteMei(itens, conf, hoje) {
  const ano = hoje.slice(0, 4), limite = Number(conf.limiteMei) || 81000;
  const fat = arred(itens.filter(l => l.status === "realizado" && baseImposto(l) && l.data.startsWith(ano)).reduce((a, l) => a + l.valor, 0));
  return { fat, limite, pct: fat / limite };
}

return { FORMAS, CATS, CUSTO_VAR, addDays, addMonths, monthKey, endOfMonth, wd, arred, norm, signed, soma, saldoRealizado, inicioDoSaldo, mediaVendas, ritmoCaixa, atrasadosReceber, serie, analisa, resumoMes, resumoItens, aplicarPersonalizadas, saldoContatos, telefoneWhats, impostoEstimado, itensResultado };
})();
export const { FORMAS, CATS, CUSTO_VAR, addDays, addMonths, monthKey, endOfMonth, wd, arred, norm, signed, soma, saldoRealizado, inicioDoSaldo, mediaVendas, ritmoCaixa, atrasadosReceber, serie, analisa, resumoMes, resumoItens, aplicarPersonalizadas, saldoContatos, telefoneWhats, impostoEstimado, itensResultado } = D;

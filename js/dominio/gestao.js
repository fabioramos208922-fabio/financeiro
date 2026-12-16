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

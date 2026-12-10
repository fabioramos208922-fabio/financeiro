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

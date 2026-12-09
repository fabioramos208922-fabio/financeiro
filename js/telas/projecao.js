/* Aba Projeção. */
let horiz = "30";

function renderProj() {
  const itens = comImposto(allItens()), vendas = med();
  const fim = horiz === "mes" ? endOfMonth(HOJE) : addDays(HOJE, Number(horiz));
  $$("#segHoriz button").forEach(b => b.setAttribute("aria-pressed", b.dataset.h === horiz));
  $("#alertProj").innerHTML = alertaHTML(itens, fim) + atrasadosHTML(itens, fim);
  contaProjecao(itens, fim, vendas);
  // alguns dias já realizados antes de hoje, para ver de onde a linha vem
  const antes = addDays(HOJE, -10), ini = antes > cfg.saldoData ? antes : cfg.saldoData < HOJE ? cfg.saldoData : HOJE;
  desenharSaldo("#chartProj", serie(itens, cfg, HOJE, ini, fim, vendas), 340);

  const prev = itens.filter(l => l.status === "previsto" && l.data <= fim).sort((x, y) => x.data.localeCompare(y.data));
  const pagar = prev.filter(l => !ehEntrada(l)), receber = prev.filter(ehEntrada);
  $("#listPagar").innerHTML = pagar.map(liPrev).join("") || vazio("Nenhuma conta a pagar lançada nesse período.");
  $("#listReceber").innerHTML = receber.map(liPrev).join("") || vazio("Nada a receber lançado nesse período.");
  $("#totPagar").innerHTML = contar(soma(pagar));
  $("#totReceber").innerHTML = contar(soma(receber));
}

/* A conta por trás da linha: saldo de hoje + vai entrar − vai sair = saldo previsto. */
function contaProjecao(itens, fim, vendas) {
  const saldo = saldoRealizado(itens, cfg, HOJE), a = analisa(serie(itens, cfg, HOJE, HOJE, fim, vendas)), final = a.fim.v;
  const mov = movimentosFuturos(itens, cfg, HOJE).filter(m => m.d <= fim).map(m => m.l);
  const entra = mov.filter(ehEntrada), sai = mov.filter(l => !ehEntrada(l));
  const totEntra = soma(entra), totSai = soma(sai), media = vendas ? arred(final - saldo - totEntra + totSai) : 0;
  const qtd = (lista, nome) => (lista.length ? `${lista.length} ${lista.length > 1 ? "lançamentos" : "lançamento"} ${nome}` : `nada lançado ${nome}`);
  const bloco = (titulo, valor, nota, cls = "") => `<div class="pj-bloco ${cls}"><span class="lb">${titulo}</span><b class="num">${contar(valor)}</b><span class="s">${nota}</span></div>`;
  const desdeZero = saldoAutomatico(cfg) && cfg.saldoData < HOJE;
  const sinal = s => `<span class="pj-sinal" aria-hidden="true">${s}</span>`;
  const lado = v => (v < 0 ? "pj-neg" : "pj-pos");
  $("#projConta").innerHTML = bloco("Saldo hoje", saldo, desdeZero ? `entrou − saiu desde ${dLong(cfg.saldoData)}` : "o que já entrou e saiu", lado(saldo))
    + sinal("+") + bloco("Vai entrar", totEntra + media, qtd(entra, "a receber") + (media ? ` + ${fmt(media)} de vendas médias` : ""))
    + sinal("−") + bloco("Vai sair", totSai, qtd(sai, "a pagar"))
    + sinal("=") + bloco("Saldo em " + dLong(fim), final, final < 0 ? "vai faltar" : a.primeiroNeg ? "sobra no fim, mas falta antes" : "vai sobrar", "pj-final " + lado(final));

  const imposto = sai.some(l => l.auto);
  $("#projNota").textContent = !mov.length && !vendas
    ? 'Nada lançado para os próximos dias, então a linha fica no saldo de hoje. Lance o que vai receber e pagar em "+ Lançar", escolhendo "Vai acontecer".'
    : (vendas ? "Lançamentos + média de vendas das últimas 4 semanas (ligada em Configurações)." : "Só com os valores que você lançou.")
      + (imposto ? " Inclui o DAS calculado pela sua alíquota." : "");
  if (desdeZero) $("#projNota").textContent += " O saldo começou do zero: se você já tinha dinheiro no caixa ou no banco, informe em Configurações.";
}

$("#segHoriz").addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b || !cfg) return;
  horiz = b.dataset.h;
  renderProj();
  animar($("#p-projecao"));
});

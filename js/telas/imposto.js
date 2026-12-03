/* Cartão "Imposto" em Configurações (Simples Nacional ou MEI). O cálculo fica em
   js/dominio/gestao.js: impostoEstimado (projeção) e itensResultado (lucro do mês). */
const IMPOSTO_PADRAO = { ligado: false, regime: "simples", aliquota: 0, valorMei: 0, limiteMei: 81000, dia: 20 };
const numBR = v => (v ? String(v).replace(".", ",") : "");

function mostrarCamposRegime(regime) {
  $$("#imCard .im-simples").forEach(e => { e.hidden = regime !== "simples"; });
  $$("#imCard .im-mei").forEach(e => { e.hidden = regime !== "mei"; });
}

function renderImposto() {
  const o = { ...IMPOSTO_PADRAO, ...(cfg.imposto || {}) };
  const foco = document.activeElement;
  if (!(foco && foco.closest && foco.closest("#imCard"))) {
    $("#imLigado").checked = o.ligado;
    $("#imRegime").value = o.regime;
    $("#imAliq").value = numBR(o.aliquota);
    $("#imValorMei").value = numBR(o.valorMei);
    $("#imLimite").value = fmtCampo(o.limiteMei);
    $("#imDia").value = o.dia || 20;
    mostrarCamposRegime(o.regime);
  }
  const pronto = impostoPronto(o);
  $("#imEstado").textContent = pronto ? (o.regime === "mei" ? "MEI ligado" : "Simples ligado") : "Desligado";
  $("#imEstado").className = "chip" + (pronto ? " in" : "");

  if (!pronto) {
    $("#imResumo").innerHTML = vazio(o.regime === "mei" ? "Ligue e coloque o valor do DAS MEI para ver o imposto do mês."
      : "Ligue e coloque a alíquota para ver o DAS estimado deste mês e do mês passado.");
    return;
  }
  const itens = allItens(), mk = monthKey(HOJE), mesAnt = monthKey(addMonths(mk + "-01", -1));
  const estimados = impostoEstimado(itens, o, HOJE, med());
  const linha = (ref, titulo) => {
    const e = estimados.find(x => x.mesRef === ref);
    const mesVenc = monthKey(addMonths(ref + "-01", 1));
    if (e) {
      const nota = o.regime === "mei" ? "valor fixo do MEI"
        : (ref === mk ? `${fmt(e.fat.real)} já entrou + ${fmt(e.fat.previsto)} previsto até o fim do mês` : `${fmt(e.fat.real)} de faturamento`)
          + ` × ${numBR(o.aliquota)}%`;
      return `<div class="cb-linha"><span><b>${titulo}</b><br><span class="small muted">${nota}</span></span><span class="sp"></span>
        <span class="r"><b class="num neg">${fmt(e.valor)}</b><br><span class="small muted">vence ${dBR(e.data)}</span></span></div>`;
    }
    const txt = dasLancado(itens, mesVenc) ? "DAS já lançado (o valor de verdade vale no lugar do estimado)"
      : mesVenc + "-" + String(o.dia).padStart(2, "0") < HOJE ? "já venceu" : "sem faturamento";
    return `<div class="cb-linha"><b>${titulo}</b><span class="sp"></span><span class="small muted">${txt}</span></div>`;
  };
  let html = `<div class="cb-lista">${linha(mesAnt, "DAS de " + mesNome(mesAnt))}${linha(mk, "DAS de " + mesNome(mk))}</div>
    <p class="small muted">O imposto já está descontado do lucro de cada mês (em Hoje, Painel, Resultado do mês e Relatórios).</p>`;
  if (o.regime === "mei") html += avisoLimiteMei(itens, o, true);
  $("#imResumo").innerHTML = html;
}

/* Barra do limite do MEI. completo: mostra mesmo longe do limite (no cartão de Configurações). */
function avisoLimiteMei(itens, o, completo) {
  const { fat, limite, pct } = limiteMei(itens, o, HOJE);
  if (!completo && pct < 0.8) return "";
  const tipo = pct >= 1 ? "bad" : pct >= 0.8 ? "info" : "ok";
  const titulo = pct >= 1 ? "Passou do limite do MEI neste ano." : pct >= 0.8 ? "Perto do limite do MEI." : "Dentro do limite do MEI.";
  const conselho = pct >= 1 ? " Fale com o contador: pode ser preciso mudar para o Simples Nacional e pagar imposto sobre o que passou."
    : pct >= 0.8 ? " Fale com o contador antes de passar do limite." : "";
  return alerta(tipo, pct >= 1 ? "!" : "%", titulo,
    `Faturou <b class="num">${fmt(fat)}</b> de ${fmt(limite)} em ${HOJE.slice(0, 4)} (${Math.round(pct * 100)}%).${conselho}
    <div class="pd-trilha" style="margin-top:8px"><i style="width:${Math.min(100, pct * 100).toFixed(0)}%"></i></div>`);
}

$("#imRegime").addEventListener("change", e => mostrarCamposRegime(e.target.value));

$("#imSalvar").onclick = () => {
  if (!cfg) return;
  const regime = $("#imRegime").value, ligado = $("#imLigado").checked;
  const aliq = parseBR($("#imAliq").value || "0"), valorMei = parseBR($("#imValorMei").value || "0");
  const limite = parseBR($("#imLimite").value || "81000"), dia = Math.round(Number($("#imDia").value) || 20);
  if (isNaN(aliq) || aliq < 0 || aliq > 33) { toast("Alíquota entre 0 e 33%, por exemplo 6,5"); return; }
  if (isNaN(valorMei) || valorMei < 0 || isNaN(limite) || limite <= 0) { toast("Confira os valores"); return; }
  if (dia < 1 || dia > 28) { toast("Dia de vencimento entre 1 e 28"); return; }
  if (ligado && regime === "simples" && !aliq) { toast("Coloque a alíquota efetiva"); return; }
  if (ligado && regime === "mei" && !valorMei) { toast("Coloque o valor do DAS MEI"); return; }
  cfg.imposto = { ligado, regime, aliquota: arred(aliq), valorMei: arred(valorMei), limiteMei: arred(limite), dia };
  if (demo) { render(); toast("Na demonstração isso não é salvo"); return; }
  persist("cfg");
  render();
  toast(ligado ? "Imposto ligado: já desconta do lucro e entra na projeção" : "Cálculo do imposto desligado");
};

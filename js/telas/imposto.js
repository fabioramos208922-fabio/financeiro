/* Cartão "Imposto (Simples Nacional)" em Configurações. O cálculo fica em
   js/dominio/gestao.js (impostoEstimado); a projeção usa o resultado como conta a pagar. */
function renderImposto() {
  const o = { ligado: false, aliquota: 0, dia: 20, ...(cfg.imposto || {}) };
  const foco = document.activeElement;
  if (!(foco && foco.closest && foco.closest("#imCard"))) {
    $("#imLigado").checked = o.ligado;
    $("#imAliq").value = o.aliquota ? String(o.aliquota).replace(".", ",") : "";
    $("#imDia").value = o.dia || 20;
  }
  $("#imEstado").textContent = o.ligado && o.aliquota ? "Ligado" : "Desligado";
  $("#imEstado").className = "chip" + (o.ligado && o.aliquota ? " in" : "");

  if (!o.ligado || !o.aliquota) {
    $("#imResumo").innerHTML = vazio("Ligue e coloque a alíquota para ver o DAS estimado deste mês e do mês passado.");
    return;
  }
  const itens = allItens(), mk = monthKey(HOJE), mesAnt = monthKey(addMonths(mk + "-01", -1));
  const estimados = impostoEstimado(itens, o, HOJE, med());
  const linha = (ref, titulo) => {
    const e = estimados.find(x => x.mesRef === ref);
    const mesVenc = monthKey(addMonths(ref + "-01", 1));
    if (e) {
      const nota = ref === mk ? `${fmt(e.fat.real)} já entrou + ${fmt(e.fat.previsto)} previsto até o fim do mês` : `${fmt(e.fat.real)} de faturamento`;
      return `<div class="cb-linha"><span><b>${titulo}</b><br><span class="small muted">${nota} × ${String(o.aliquota).replace(".", ",")}%</span></span><span class="sp"></span>
        <span class="r"><b class="num neg">${fmt(e.valor)}</b><br><span class="small muted">vence ${dBR(e.data)}</span></span></div>`;
    }
    const txt = dasLancado(itens, mesVenc) ? "DAS já lançado (o valor de verdade vale no lugar do estimado)"
      : mesVenc + "-" + String(o.dia).padStart(2, "0") < HOJE ? "já venceu" : "sem faturamento";
    return `<div class="cb-linha"><b>${titulo}</b><span class="sp"></span><span class="small muted">${txt}</span></div>`;
  };
  $("#imResumo").innerHTML = `<div class="cb-lista">${linha(mesAnt, "DAS de " + mesNome(mesAnt))}${linha(mk, "DAS de " + mesNome(mk))}</div>`;
}

$("#imSalvar").onclick = () => {
  if (!cfg) return;
  const aliq = parseBR($("#imAliq").value || "0"), dia = Math.round(Number($("#imDia").value) || 20);
  if (isNaN(aliq) || aliq < 0 || aliq > 33) { toast("Alíquota entre 0 e 33%, por exemplo 6,5"); return; }
  if (dia < 1 || dia > 28) { toast("Dia de vencimento entre 1 e 28"); return; }
  const ligado = $("#imLigado").checked;
  if (ligado && !aliq) { toast("Coloque a alíquota efetiva"); return; }
  cfg.imposto = { ligado, aliquota: arred(aliq), dia };
  if (demo) { render(); toast("Na demonstração isso não é salvo"); return; }
  persist("cfg");
  render();
  toast(ligado ? "Imposto ligado: o DAS estimado já entra na projeção" : "Cálculo do imposto desligado");
};

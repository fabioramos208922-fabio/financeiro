/* Aba Painel: visão geral do negócio em um lugar só.
   Indicadores com minigráficos, saúde do caixa, entradas mês a mês (este ano x ano passado),
   mapa de calor dos dias da semana e de onde veio o dinheiro. */

/* Últimos n meses terminando em mk (o mais antigo primeiro). */
function mesesAte(mk, n) {
  const out = [mk];
  while (out.length < n) out.unshift(mesAnt(out[0]));
  return out;
}

/* Minigráfico de linha com área. */
function miniGrafico(valores, cor) {
  const W = 120, H = 36, n = valores.length;
  if (n < 2) return "";
  const min = Math.min(...valores), max = Math.max(...valores), faixa = max - min || 1;
  const pts = valores.map((v, i) => [(i / (n - 1)) * W, 3 + (H - 6) * (1 - (v - min) / faixa)]);
  const linha = pts.map(p => p.map(c => c.toFixed(1)).join(",")).join(" ");
  return `<svg class="pd-mini" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <polygon points="0,${H} ${linha} ${W},${H}" fill="${cor}" opacity=".14"/>
    <polyline points="${linha}" fill="none" stroke="${cor}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
  </svg>`;
}

function kpi(cor, titulo, valor, nota, valores, corLinha) {
  return `<div class="pd-kpi pd-${cor}"><span class="lb">${titulo}</span><span class="v num">${valor}</span>
    <span class="s">${nota}</span>${miniGrafico(valores, corLinha)}</div>`;
}

/* Nota de 0 a 100: fôlego do caixa, margem, lucro do mês e o que a projeção mostra. */
function saudeDoCaixa(itens, saldo, r) {
  const folego = diasDeFolego(itens, saldo, HOJE);
  const margem = r.entradas ? r.margem / r.entradas : 0;
  const proj = situacao(itens, addDays(HOJE, 30)).estado;
  const partes = [
    { nome: "Fôlego do caixa", pts: folego === null ? 20 : Math.min(40, folego / 60 * 40), max: 40,
      txt: folego === null ? "sem saídas lançadas em 90 dias" : folego + " dias" },
    { nome: "Margem de contribuição", pts: Math.max(0, Math.min(30, margem / 0.4 * 30)), max: 30,
      txt: r.entradas ? Math.round(margem * 100) + "%" : "sem entradas no mês" },
    { nome: "Resultado do mês", pts: r.resultado > 0 ? 15 : r.resultado === 0 ? 7 : 0, max: 15,
      txt: r.resultado > 0 ? "lucro" : r.resultado < 0 ? "prejuízo" : "zerado, sem movimento" },
    { nome: "Próximos 30 dias", pts: { ok: 15, warn: 7, bad: 0 }[proj], max: 15,
      txt: { ok: "sem aperto", warn: "fica apertado", bad: "vai faltar" }[proj] },
  ];
  const nota = Math.round(partes.reduce((a, p) => a + p.pts, 0));
  return { nota, partes };
}

function medidor({ nota, partes }) {
  const nivel = nota >= 70 ? ["ok", "Saudável"] : nota >= 40 ? ["warn", "Atenção"] : ["bad", "Em risco"];
  const arco = "M 20 110 A 90 90 0 0 1 200 110";
  return `<div class="pd-medidor">
      <svg viewBox="0 0 220 124" role="img" aria-label="Saúde do caixa: ${nota} de 100">
        <path d="${arco}" class="pd-trilho" pathLength="100"/>
        <path d="${arco}" class="pd-arco pd-${nivel[0]}" pathLength="100" style="stroke-dasharray:${nota} 100"/>
      </svg>
      <div class="pd-nota"><b>${nota}</b><span>de 100</span><span class="pd-selo pd-${nivel[0]}">${nivel[1]}</span></div>
    </div>
    <ul class="pd-partes">${partes.map(p => `<li><span>${p.nome}<small>${p.txt}</small></span>
      <span class="pd-trilha"><i style="width:${(p.pts / p.max * 100).toFixed(0)}%"></i></span><b>${Math.round(p.pts)}/${p.max}</b></li>`).join("")}</ul>`;
}

/* Entradas de cada mês deste ano lado a lado com o ano passado. */
function barrasDoAno(itens) {
  const ano = Number(HOJE.slice(0, 4)), mesAtual = Number(HOJE.slice(5, 7));
  const este = resumoAno(itens, ano).meses, antes = resumoAno(itens, ano - 1).meses;
  const max = Math.max(1, ...este.map(m => m.entradas), ...antes.map(m => m.entradas));
  const totalEste = este.reduce((a, m) => a + m.entradas, 0);
  const totalAntes = antes.slice(0, mesAtual).reduce((a, m) => a + m.entradas, 0);
  $("#pdAnoNota").innerHTML = `${fmt(totalEste)} em ${ano} ${delta(totalEste, totalAntes)} <span>vs jan a ${MESES[mesAtual - 1]} de ${ano - 1}</span>`;
  $("#pdAnoLeg").innerHTML = `<span><i class="pd-q-este"></i>${ano}</span><span><i class="pd-q-antes"></i>${ano - 1}</span>`;
  return este.map((m, i) => {
    const a = antes[i], h = v => (v / max * 100).toFixed(1) + "%";
    const futuro = i + 1 > mesAtual ? " futuro" : "", atual = i + 1 === mesAtual ? " atual" : "";
    return `<button type="button" class="pd-mes${futuro}${atual}" data-mes="${MESES_L[i]}" data-este="${m.entradas}" data-antes="${a.entradas}" aria-label="${MESES_L[i]}: ${fmt(m.entradas)} em ${ano}, ${fmt(a.entradas)} em ${ano - 1}">
      <span class="pd-cols"><i class="pd-antes coluna" style="height:${h(a.entradas)};animation-delay:${i * 50}ms"></i><i class="pd-este coluna" style="height:${h(m.entradas)};animation-delay:${i * 50 + 25}ms"></i></span>
      <span class="pd-rot">${MESES[i]}</span></button>`;
  }).join("");
}

/* Mapa de calor: entradas por dia da semana nas últimas 8 semanas. */
function mapaDeCalor(itens) {
  const SEMANAS = 8, ordem = [1, 2, 3, 4, 5, 6, 0];
  const seg = addDays(HOJE, -((wd(HOJE) + 6) % 7)), ini = addDays(seg, -7 * (SEMANAS - 1));
  const porDia = {};
  for (const l of itens) {
    if (l.status === "realizado" && l.tipo === "entrada" && l.data >= ini && l.data <= HOJE) porDia[l.data] = (porDia[l.data] || 0) + l.valor;
  }
  const max = Math.max(1, ...Object.values(porDia));
  let html = `<span></span>` + Array.from({ length: SEMANAS }, (_, s) => `<span class="pd-cab">${dBR(addDays(ini, 7 * s))}</span>`).join("");
  for (const d of ordem) {
    html += `<span class="pd-dia">${SEM[d]}</span>`;
    for (let s = 0; s < SEMANAS; s++) {
      const dia = addDays(ini, 7 * s + (d + 6) % 7), v = porDia[dia] || 0;
      if (dia > HOJE) { html += `<i class="pd-cel vazio"></i>`; continue; }
      const nivel = v ? Math.max(1, Math.ceil(v / max * 4)) : 0;
      html += `<i class="pd-cel n${nivel}" title="${SEM_L[d]}, ${dLong(dia)}: ${fmt(v)}" style="animation-delay:${(s * 7 + ordem.indexOf(d)) * 12}ms"></i>`;
    }
  }
  return html;
}

/* Rosca com as formas de recebimento do mês. */
function roscaFormas(r) {
  const ent = Object.entries(r.porForma).filter(e => e[1] > 0).sort((a, b) => b[1] - a[1]);
  if (!ent.length) return vazio("Nenhuma entrada neste mês ainda.");
  const total = ent.reduce((a, e) => a + e[1], 0), R = 52, C = 2 * Math.PI * R;
  let feito = 0, aneis = "";
  for (const [k, v] of ent) {
    const parte = v / total * C;
    aneis += `<circle cx="70" cy="70" r="${R}" stroke="${COR_FORMA[k] || COR_NEUTRA}" stroke-dasharray="${Math.max(0, parte - 2).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-feito).toFixed(2)}"><title>${esc(FORMAS[k] || k)}: ${fmt(v)}</title></circle>`;
    feito += parte;
  }
  return `<div class="pd-rosca"><svg viewBox="0 0 140 140" role="img" aria-label="Entradas por forma de recebimento">
      <g transform="rotate(-90 70 70)">${aneis}</g></svg>
      <div class="pd-centro"><b class="num">${compact(Math.round(total))}</b><span>entradas</span></div></div>
    <ul class="pd-leg">${ent.map(([k, v]) => `<li>${quadrado(COR_FORMA[k] || COR_NEUTRA)}<span>${esc(FORMAS[k] || k)}</span><b class="num">${Math.round(v / total * 100)}%</b></li>`).join("")}</ul>`;
}

function renderPainel() {
  const itens = allItens(), mk = monthKey(HOJE), meses = mesesAte(mk, 6);
  const ir = paraResultado(itens), r = resumoMes(ir, mk), { ra, txt } = resumoComp(ir, mk);
  const saldo = saldoRealizado(itens, cfg, HOJE);
  const rs = meses.map(m => resumoMes(ir, m));
  const saldos = Array.from({ length: 30 }, (_, i) => saldoRealizado(itens, cfg, addDays(HOJE, i - 29)));
  const pct = r.entradas ? Math.round(r.margem / r.entradas * 100) : 0;

  $("#pdSub").textContent = `${SEM_L[wd(HOJE)]}, ${dLong(HOJE)} · ${mesNome(mk)} até agora`;
  $("#pdKpis").innerHTML =
    kpi("azul", "Saldo hoje", contar(saldo), "caixa + banco · últimos 30 dias", saldos, "var(--accent)") +
    kpi("verde", "Entrou em " + mesNome(mk), contar(r.entradas), delta(r.entradas, ra.entradas) + " " + txt, rs.map(x => x.entradas), "var(--in-fill)") +
    kpi("rosa", "Saiu em " + mesNome(mk), contar(r.saidas), delta(r.saidas, ra.saidas, true) + " " + txt, rs.map(x => x.saidas), "var(--out-fill)") +
    kpi("lilas", r.resultado >= 0 ? "Lucro do mês" : "Prejuízo do mês", contar(r.resultado), `margem de contribuição ${pct}%`, rs.map(x => x.resultado), "#6a5ae0");

  $("#pdSaude").innerHTML = medidor(saudeDoCaixa(itens, saldo, r));
  $("#pdAno").innerHTML = barrasDoAno(itens);
  $("#pdCalor").innerHTML = mapaDeCalor(itens);
  $("#pdFormas").innerHTML = roscaFormas(r);
}

/* Dica ao passar o mouse (ou tocar) num mês do gráfico do ano. */
(() => {
  const caixa = $("#pdAno"), dica = $("#pdDica"), ano = () => Number(HOJE.slice(0, 4));
  const mostrar = alvo => {
    const b = alvo && alvo.closest(".pd-mes");
    if (!b) { dica.hidden = true; return; }
    const este = Number(b.dataset.este), antes = Number(b.dataset.antes);
    dica.innerHTML = `<b>${b.dataset.mes}</b><span><i class="pd-q-este"></i>${ano()}: ${fmt(este)}</span><span><i class="pd-q-antes"></i>${ano() - 1}: ${fmt(antes)}</span>${antes ? `<span>${delta(este, antes)} no mês</span>` : ""}`;
    dica.hidden = false;
    // a dica fica no cartão, logo acima das colunas, seguindo o mês
    const c = caixa.getBoundingClientRect(), k = caixa.parentElement.getBoundingClientRect(), r = b.getBoundingClientRect();
    const x = Math.min(c.right - k.left - dica.offsetWidth, Math.max(c.left - k.left, r.left - k.left + r.width / 2 - dica.offsetWidth / 2));
    dica.style.transform = `translate(${x}px, ${c.top - k.top}px)`;
  };
  caixa.addEventListener("pointerover", e => mostrar(e.target));
  caixa.addEventListener("pointerleave", () => mostrar(null));
  caixa.addEventListener("focusin", e => mostrar(e.target));
  caixa.addEventListener("focusout", () => mostrar(null));
})();

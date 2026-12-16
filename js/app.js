/* Ponto de partida: abas, ações gerais e inicialização. */
/* Uma tela com problema não pode deixar as outras em branco. */
function desenharTela(tela) {
  try { tela(); } catch (e) {
    console.error(e);
    setSync("Uma parte da tela não carregou. Aperte Ctrl+F5.");
  }
}

function render() {
  $("#bizName").textContent = (cfg && cfg.nome) || "";
  if (!cfg) return;
  cfg.saldoData = inicioDoSaldo(allItens(), cfg);
  aplicarPersonalizadas(cfg.personalizadas);
  montarFiltroCat();
  desenharTela(renderHoje);
  desenharTela(renderPainel);
  desenharTela(renderProj);
  desenharTela(renderAvisos);
  desenharTela(renderContatos);
  desenharTela(renderLanc);
  desenharTela(renderRes);
  desenharTela(renderMetas);
  desenharTela(renderRelatorios);
  desenharTela(renderPersonalizadas);
  desenharTela(renderCfg);
  desenharTela(renderCobranca);
  desenharTela(renderIntegracoes);
  desenharTela(renderCrm);
  desenharTela(renderImposto);
  // na primeira vez conta do zero; depois, só o que mudou
  animar(painelAtivo(), !render.jaAnimou);
  render.jaAnimou = true;
}

/* ---------- abas ---------- */
const TABS = $$(".tab").map(b => b.dataset.tab);

/* Aba escondida (como a Admin para quem não é admin) não abre nem pelo endereço (#admin), nem pelo teclado. */
const abaLiberada = t => { const b = $("#t-" + t); return Boolean(b) && !b.hidden; };

function showTab(t) {
  if (!abaLiberada(t)) t = TABS[0];
  $$(".tab").forEach(b => {
    const ativa = b.dataset.tab === t;
    b.setAttribute("aria-selected", ativa);
    b.tabIndex = ativa ? 0 : -1;
    if (ativa) b.scrollIntoView({ block: "nearest", inline: "center" }); // barra do celular rola
  });
  $$(".panel").forEach(p => p.classList.toggle("on", p.id === "p-" + t));
  if (location.hash !== "#" + t) history.replaceState(null, "", "#" + t);
  if (render.jaAnimou) animar(painelAtivo(), true);
}

function abrirPeloEndereco() {
  const t = location.hash.slice(1);
  if (TABS.includes(t)) showTab(t);
}

$$(".tab").forEach(b => { b.onclick = () => showTab(b.dataset.tab); });
$(".tabs").addEventListener("keydown", e => {
  const passo = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!passo || !e.target.dataset.tab) return;
  const abertas = TABS.filter(abaLiberada);
  const t = abertas[(abertas.indexOf(e.target.dataset.tab) + passo + abertas.length) % abertas.length];
  showTab(t);
  $("#t-" + t).focus();
});
window.addEventListener("hashchange", abrirPeloEndereco);

/* ---------- botões dentro das listas ---------- */
document.addEventListener("click", e => {
  const b = e.target.closest("[data-baixa],[data-edit],[data-delrule],[data-goto]");
  if (!b) return;
  const { goto, edit: editar, baixa, delrule } = b.dataset;
  if (goto) { showTab(goto); window.scrollTo({ top: 0 }); }
  if (editar) { const l = findItem(editar); if (l) abrirLanc(l); }
  if (baixa) {
    const l = findItem(baixa);
    if (!l) return;
    darBaixa(l, { data: HOJE });
    render();
    toast(ehEntrada(l) ? "Marcado como recebido hoje" : "Marcado como pago hoje");
  }
  if (delrule) { cfg.regras.splice(Number(delrule), 1); persist("cfg"); render(); }
});

/* Redesenha os gráficos quando a largura muda. */
let larguraTela = innerWidth, esperaLargura;
window.addEventListener("resize", () => {
  if (innerWidth === larguraTela) return;
  larguraTela = innerWidth;
  clearTimeout(esperaLargura);
  esperaLargura = setTimeout(render, 150);
});

/* Luz dos cartões acompanha o mouse. */
let luzPendente = null, luzQuadro = 0;
document.addEventListener("pointermove", e => {
  const t = e.target.closest && e.target.closest(".tile");
  if (!t) { luzPendente = null; return; }
  luzPendente = { t, x: e.clientX, y: e.clientY };
  if (luzQuadro) return;
  luzQuadro = requestAnimationFrame(() => {
    luzQuadro = 0;
    const p = luzPendente;
    if (!p || !p.t.isConnected) return;
    const r = p.t.getBoundingClientRect();
    p.t.style.setProperty("--mx", p.x - r.left + "px");
    p.t.style.setProperty("--my", p.y - r.top + "px");
  });
});

/* Virou o dia com a página aberta. */
document.addEventListener("visibilitychange", () => {
  const agora = isoDate(new Date());
  if (document.hidden || agora === HOJE) return;
  HOJE = agora;
  render();
});

abrirPeloEndereco();
init();

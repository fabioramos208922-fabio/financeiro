/* Vidro líquido (estilo iPhone) no site todo: as bordas dos cartões curvam a luz do fundo.
   Usa o mesmo mapa de deslocamento do login (js/vidro.js). Só no Chrome e Edge;
   nos outros navegadores fica o vidro fosco do css/vidro-site.css.

   Um filtro por tamanho (e tipo), compartilhado: os indicadores, que são redesenhados a
   cada mudança, reaproveitam o filtro já pronto em vez de gerar outro. */
const ALVOS_VIDRO = {
  ".top":   { bevel: 18, escala: 42, aberracao: 4, frost: 1.5 },
  ".tabs":  { bevel: 16, escala: 34, aberracao: 4, frost: 1.5 },
  ".hero":  { bevel: 24, escala: 56, aberracao: 6, frost: 1.5 },
  ".modal": { bevel: 24, escala: 50, aberracao: 5, frost: 6 },
  ".pd-kpi": { bevel: 22, escala: 50, aberracao: 5, frost: 3 },
};
/* Os cartões que rolam com a página (.card, .tile, .alert) ficam só com o vidro fosco do CSS:
   com a curva da luz neles a rolagem caía de ~190 para ~30 quadros por segundo. */
const SELETOR_VIDRO = Object.keys(ALVOS_VIDRO).join(",");
const celular = () => matchMedia("(max-width:900px)").matches;
const filtrosVidro = new Map();
const observados = new Set();
let caixaFiltros = null;

function opcoesVidro(el) {
  for (const [sel, o] of Object.entries(ALVOS_VIDRO)) if (el.matches(sel)) return o;
  return ALVOS_VIDRO[".pd-kpi"];
}

function filtroVidro(w, h, raio, o) {
  const chave = `${w}x${h}r${raio}e${o.escala}f${o.frost}`;
  if (!filtrosVidro.has(chave)) {
    filtrosVidro.set(chave, (async () => {
      const mapa = await mapaDeslocamento({
        width: w, height: h, radius: Math.min(raio, w / 2, h / 2),
        bevelDepth: Math.min(o.bevel, Math.min(w, h) / 2), dpr: 1,
      });
      await new Promise(ok => { const img = new Image(); img.onload = img.onerror = ok; img.src = mapa; });
      if (!caixaFiltros) {
        caixaFiltros = document.createElement("div");
        caixaFiltros.className = "vidro-filtro";
        caixaFiltros.setAttribute("aria-hidden", "true");
        document.body.append(caixaFiltros);
      }
      const id = "vs-" + filtrosVidro.size + "-" + Date.now().toString(36);
      caixaFiltros.insertAdjacentHTML("beforeend",
        filtroSvg({ id, mapUrl: mapa, width: w, height: h, scale: o.escala, aberration: o.aberracao, frost: o.frost }));
      return id;
    })());
  }
  return filtrosVidro.get(chave);
}

async function vidrar(el) {
  // no celular o topo não pode ter filtro (prenderia a barra de abas); no computador as abas ficam dentro da barra
  if ((el.matches(".top") && celular()) || (el.matches(".tabs") && !celular())) {
    el.style.backdropFilter = el.style.webkitBackdropFilter = "";
    return;
  }
  const w = el.offsetWidth, h = el.offsetHeight;
  if (w < 4 || h < 4) return;
  const raio = Math.round(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
  const chave = `${w}x${h}`;
  el.vidroTam = chave;
  try {
    const id = await filtroVidro(w, h, raio, opcoesVidro(el));
    if (el.vidroTam !== chave) return;   // mudou de tamanho enquanto o mapa era feito
    el.style.backdropFilter = el.style.webkitBackdropFilter = `url(#${id}) saturate(1.7) brightness(1.06)`;
  } catch (e) { /* fica o vidro fosco do CSS */ }
}

const esperaVidro = new WeakMap();
const observadorVidro = window.ResizeObserver && new ResizeObserver(entradas => {
  for (const { target: el } of entradas) {
    clearTimeout(esperaVidro.get(el));
    esperaVidro.set(el, setTimeout(() => vidrar(el), 80));
  }
});

/* Chamada no início e depois de cada render(): pega os cartões novos e larga os que saíram. */
function vidrarSite() {
  if (MODO_VIDRO !== "refrata" || !observadorVidro) return;
  for (const el of observados) {
    if (!el.isConnected) { observadorVidro.unobserve(el); observados.delete(el); }
  }
  $$(SELETOR_VIDRO).forEach(el => {
    if (observados.has(el) || el.closest("#telaLogin")) return;
    observados.add(el);
    observadorVidro.observe(el);
  });
}
vidrarSite();

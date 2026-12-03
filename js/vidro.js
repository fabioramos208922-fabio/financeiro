/* Tela de login: vidro líquido sobre o fundo azul com luzes.
   Adaptado para JavaScript puro do vidro do componente "Glass Login" de Aakash Mehra
   (liquid glass com mapa de deslocamento em SVG).

   As camadas de vidro são irmãs, nunca ancestrais, umas das outras: um elemento com
   backdrop-filter isola o fundo, e vidro dentro de vidro só veria a cor do cartão.
   No Chrome e Edge o vidro refrata as luzes do fundo; no Safari e Firefox vira vidro fosco. */

/* ---------- qual vidro o navegador aguenta ---------- */
const MODO_VIDRO = (() => {
  if (matchMedia("(prefers-reduced-transparency: reduce)").matches) return "opaco";
  const ua = navigator.userAgent;
  const safari = /Safari/.test(ua) && !/Chrome|Chromium|Edg|OPR/.test(ua);
  const url = window.CSS && CSS.supports &&
    (CSS.supports("backdrop-filter", "url(#x)") || CSS.supports("-webkit-backdrop-filter", "url(#x)"));
  return safari || !url ? "simples" : "refrata";
})();

let contaVidro = 0;

/* opcoes: raio, bevel (faixa da borda que curva a luz), escala (força da refração),
   aberracao (separação das cores), frost (desfoque extra), tint (brancura do corpo). */
function aplicarVidro(el, { raio = 999, bevel = 14, escala = 48, aberracao = 4, frost = 0.4, tint = 0.12 } = {}) {
  el.classList.add("vidro", "vidro-" + MODO_VIDRO);
  el.style.borderRadius = raio + "px";
  if (MODO_VIDRO !== "refrata") return;

  if (!el.style.backgroundColor) el.style.backgroundColor = `rgb(255 255 255 / ${tint})`;
  const fosco = "blur(10px) saturate(1.6) brightness(1.04)";
  el.style.backdropFilter = el.style.webkitBackdropFilter = fosco;

  const n = ++contaVidro;
  let blob = null, tamanho = "", espera = null;
  const montar = async (w, h) => {
    const mapa = await mapaDeslocamento({
      width: w, height: h,
      radius: Math.min(raio, w / 2, h / 2),
      bevelDepth: Math.min(bevel, Math.min(w, h) / 2),
      dpr: Math.min(devicePixelRatio || 1, 2),
    });
    await new Promise(ok => { const img = new Image(); img.onload = img.onerror = ok; img.src = mapa; });
    if (`${w}x${h}` !== tamanho) { URL.revokeObjectURL(mapa); return; }   // mudou de tamanho no meio
    if (blob) URL.revokeObjectURL(blob);
    blob = mapa;
    // id novo a cada vez: o navegador guarda o resultado do filtro pelo id
    const id = `vidro-${n}-${w}x${h}-${Date.now().toString(36)}`;
    let caixa = el.querySelector(":scope > .vidro-filtro");
    if (!caixa) { caixa = document.createElement("span"); caixa.className = "vidro-filtro"; caixa.setAttribute("aria-hidden", "true"); el.prepend(caixa); }
    caixa.innerHTML = filtroSvg({ id, mapUrl: mapa, width: w, height: h, scale: escala, aberration: aberracao, frost });
    const f = `url(#${id}) blur(0.5px) saturate(1.85) brightness(1.02)`;
    el.style.backdropFilter = el.style.webkitBackdropFilter = f;
  };
  new ResizeObserver(([e]) => {
    const b = e.borderBoxSize && e.borderBoxSize[0];
    const w = Math.round(b ? b.inlineSize : e.contentRect.width), h = Math.round(b ? b.blockSize : e.contentRect.height);
    if (w <= 1 || h <= 1 || `${w}x${h}` === tamanho) return;
    tamanho = `${w}x${h}`;
    clearTimeout(espera);
    espera = setTimeout(() => montar(w, h).catch(() => {}), 60);
  }).observe(el);
}

/* ---------- mapa de deslocamento ----------
   R = curva horizontal, G = vertical, B = brilho da borda, A = forma. 128 = sem curva. */
function sdCaixa(px, py, hw, hh, r) {
  const qx = Math.abs(px) - hw + r, qy = Math.abs(py) - hh + r;
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
}

/* inclinação de uma cúpula "squircle" → desvio pela lei de Snell; x = 0 na borda, 1 no centro */
function curvaPorProfundidade(x) {
  const u = 1 - Math.min(1, Math.max(0, x));
  const den = (1 - u ** 4) ** 0.75;
  if (den < 1e-6) return 0;
  const ti = Math.atan(Math.min(u ** 3 / den, 8));
  const st = Math.sin(ti) / 1.5;
  return st >= 1 ? Math.sin(ti) : Math.sin(ti - Math.asin(st));
}

function tabelaPhi(bevel) {
  const n = Math.max(1, Math.ceil(bevel)), phi = new Float32Array(n + 1);
  for (let d = 1; d <= n; d++) phi[d] = phi[d - 1] + curvaPorProfundidade(d / n);
  return phi;
}

function lerPhi(phi, d) {
  const max = phi.length - 1;
  if (d <= 0) return phi[0];
  if (d >= max) return phi[max];
  const i = Math.floor(d), f = d - i;
  return phi[i] * (1 - f) + phi[i + 1] * f;
}

function dadosDeslocamento({ width, height, radius, bevelDepth, dpr = 1, gain = 1.35, light = { x: -0.55, y: -0.85 } }) {
  const ll = Math.hypot(light.x, light.y) || 1, lx = light.x / ll, ly = light.y / ll;
  const W = Math.max(1, Math.round(width * dpr)), H = Math.max(1, Math.round(height * dpr));
  const hw = W / 2, hh = H / 2, r = Math.min(radius * dpr, hw, hh);
  const bevel = Math.max(1, bevelDepth * dpr), phi = tabelaPhi(bevel);

  const campo = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const py = y - hh + 0.5;
    for (let x = 0; x < W; x++) {
      const d = sdCaixa(x - hw + 0.5, py, hw, hh, r);
      campo[y * W + x] = d > 0 ? 0 : lerPhi(phi, Math.min(bevel, -d));
    }
  }

  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const py = y - hh + 0.5;
    for (let x = 0; x < W; x++) {
      const px = x - hw + 0.5, i = (y * W + x) << 2, d = sdCaixa(px, py, hw, hh, r);
      if (d > 0) { data[i] = data[i + 1] = data[i + 2] = 128; data[i + 3] = 0; continue; }
      const x0 = Math.max(0, x - 1), x1 = Math.min(W - 1, x + 1), y0 = Math.max(0, y - 1), y1 = Math.min(H - 1, y + 1);
      const dx = Math.max(-1, Math.min(1, (campo[y * W + x1] - campo[y * W + x0]) / (x1 - x0 || 1) * gain));
      const dy = Math.max(-1, Math.min(1, (campo[y1 * W + x] - campo[y0 * W + x]) / (y1 - y0 || 1) * gain));
      let brilho = 0;
      if (d >= -bevel) {
        const gx = sdCaixa(px + 1, py, hw, hh, r) - sdCaixa(px - 1, py, hw, hh, r);
        const gy = sdCaixa(px, py + 1, hw, hh, r) - sdCaixa(px, py - 1, hw, hh, r);
        const len = Math.hypot(gx, gy) || 1, dot = (gx / len) * lx + (gy / len) * ly;
        brilho = (Math.max(0, dot) + Math.max(0, -dot) * 0.35) * (1 - Math.min(1, -d / bevel));
      }
      data[i] = 128 + dx * 127;
      data[i + 1] = 128 + dy * 127;
      data[i + 2] = Math.round(brilho * 255);
      data[i + 3] = 255;
    }
  }
  return { data, width: W, height: H };
}

/* PNG em blob: o WebKit recusa data: dentro de feImage */
async function mapaDeslocamento(opts) {
  const { data, width, height } = dadosDeslocamento(opts);
  const c = document.createElement("canvas");
  c.width = width; c.height = height;
  c.getContext("2d").putImageData(new ImageData(data, width, height), 0, 0);
  const b = await new Promise(ok => c.toBlob(ok, "image/png"));
  if (!b) throw new Error("mapa não gerado");
  return URL.createObjectURL(b);
}

function filtroSvg({ id, mapUrl, width, height, scale, aberration, frost }) {
  const pad = Math.ceil(scale + aberration + 4);
  const px = (pad / Math.max(1, width)) * 100, py = (pad / Math.max(1, height)) * 100;
  const regiao = `x="-${px.toFixed(3)}%" y="-${py.toFixed(3)}%" width="${(100 + 2 * px).toFixed(3)}%" height="${(100 + 2 * py).toFixed(3)}%"`;
  const mapa = `<feImage href="${mapUrl}" xlink:href="${mapUrl}" x="0" y="0" width="${width}" height="${height}" result="map" preserveAspectRatio="none"/>`;
  const desloca = (s, res) => `<feDisplacementMap in="SourceGraphic" in2="map" scale="${s}" xChannelSelector="R" yChannelSelector="G" result="${res}"/>`;
  const corpo = aberration <= 0 ? desloca(scale, "rgb") : `${desloca(scale + aberration, "dR")}
  <feColorMatrix in="dR" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="red"/>
  ${desloca(scale, "dG")}
  <feColorMatrix in="dG" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="green"/>
  ${desloca(Math.max(0, scale - aberration), "dB")}
  <feColorMatrix in="dB" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="blue"/>
  <feBlend in="red" in2="green" mode="screen" result="rg"/>
  <feBlend in="rg" in2="blue" mode="screen" result="rgb"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="0" height="0" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden"><filter id="${id}" color-interpolation-filters="sRGB" ${regiao}>
  ${mapa}
  ${corpo}
  <feGaussianBlur in="rgb" stdDeviation="${frost}"/>
</filter></svg>`;
}

/* ---------- arrastar o cartão pelo vidro (só com mouse; no toque a página rola) ---------- */
function arrastavel(cartao) {
  let pos = { x: 0, y: 0 }, arr = null;
  cartao.addEventListener("pointerdown", e => {
    if (e.button !== 0 || e.pointerType !== "mouse" || e.target.closest("input,button,a,label")) return;
    e.preventDefault();
    cartao.setPointerCapture(e.pointerId);
    arr = { px: e.clientX, py: e.clientY, ...pos };
  });
  cartao.addEventListener("pointermove", e => {
    if (!arr) return;
    const caixa = cartao.parentElement.getBoundingClientRect(), r = cartao.getBoundingClientRect();
    const esq = r.left - pos.x, topo = r.top - pos.y;
    const x = Math.min(caixa.right - esq - r.width, Math.max(caixa.left - esq, arr.x + e.clientX - arr.px));
    const y = Math.min(caixa.bottom - topo - r.height, Math.max(caixa.top - topo, arr.y + e.clientY - arr.py));
    pos = { x, y };
    cartao.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  });
  const soltar = () => { arr = null; };
  cartao.addEventListener("pointerup", soltar);
  cartao.addEventListener("pointercancel", soltar);
}

/* ---------- montar a tela ---------- */
$$("#telaLogin [data-vidro]").forEach(el => {
  const [raio, bevel, escala, aberracao, frost, tint] = el.dataset.vidro.split(",").map(Number);
  aplicarVidro(el, { raio, bevel, escala, aberracao, frost, tint });
});
arrastavel($("#lgCartao"));


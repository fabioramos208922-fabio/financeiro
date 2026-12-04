/* Gera css/fundo-login.svg: fundo preto e dourado da tela de login, todo em vetor
   (mapa-múndi de pontos, rotas de luz, gráfico de velas, ondas douradas, cartão e moedas).
   Rodar: node testes/gerar-fundo-login.js */
const fs = require("fs"), path = require("path");
const W = 1672, H = 941;

/* números "aleatórios" sempre iguais, para o desenho não mudar a cada geração */
let semente = 7;
const rnd = () => ((semente = (semente * 16807) % 2147483647) - 1) / 2147483646;
const f = n => +n.toFixed(1);

/* ---------- mapa-múndi em pontos ---------- */
const CONTINENTES = [
  // América do Norte
  [[-168,66],[-156,71],[-140,70],[-120,72],[-95,72],[-80,73],[-70,66],[-62,60],[-55,51],[-66,44],[-70,42],[-76,35],[-81,31],[-80,25],[-84,30],[-90,29],[-97,27],[-97,22],[-105,20],[-95,16],[-88,15],[-84,10],[-78,8],[-83,12],[-90,15],[-100,17],[-106,23],[-112,30],[-118,34],[-124,40],[-125,48],[-133,55],[-145,60],[-155,58],[-165,60]],
  // Groenlândia
  [[-58,76],[-45,82],[-25,83],[-18,76],[-22,70],[-40,60],[-50,63],[-55,70]],
  // América do Sul
  [[-80,10],[-72,12],[-62,11],[-52,5],[-50,0],[-44,-2],[-35,-6],[-38,-14],[-41,-22],[-48,-26],[-53,-33],[-58,-36],[-62,-40],[-65,-45],[-68,-52],[-70,-55],[-74,-50],[-74,-42],[-72,-32],[-71,-18],[-76,-14],[-81,-6],[-80,0],[-78,4]],
  // Europa
  [[-10,37],[-9,43],[-2,44],[-4,48],[2,51],[6,53],[9,55],[10,58],[6,62],[12,66],[16,69],[24,71],[30,70],[40,67],[45,62],[42,55],[35,48],[30,46],[28,41],[23,38],[21,40],[16,38],[13,43],[8,44],[3,43],[-2,37],[-6,36]],
  // Grã-Bretanha e Irlanda
  [[-6,50],[1,51],[0,53],[-2,56],[-5,58],[-6,55],[-5,53]], [[-10,52],[-6,52],[-6,55],[-9,55]],
  // Escandinávia (reforço)
  [[5,59],[12,56],[18,60],[22,65],[28,70],[18,70],[10,64]],
  // África
  [[-17,14],[-17,21],[-13,27],[-10,30],[-6,35],[0,36],[10,37],[11,33],[20,31],[25,32],[32,31],[34,27],[37,20],[39,15],[43,12],[51,12],[49,6],[42,-1],[40,-10],[40,-16],[35,-24],[33,-29],[27,-34],[20,-35],[18,-30],[15,-24],[12,-17],[13,-12],[9,-2],[9,4],[3,6],[-4,5],[-8,4],[-13,8],[-15,11]],
  // Madagascar
  [[44,-13],[50,-15],[49,-24],[44,-25],[43,-20]],
  // Ásia
  [[28,41],[33,42],[40,41],[42,45],[47,43],[50,46],[52,42],[54,38],[48,30],[51,26],[56,25],[57,22],[59,23],[62,25],[66,25],[68,23],[72,21],[73,16],[76,9],[78,8],[80,13],[80,16],[86,20],[90,22],[92,21],[94,17],[98,16],[98,9],[100,4],[103,2],[104,9],[106,10],[109,12],[109,18],[107,21],[111,21],[117,23],[121,28],[122,31],[121,36],[119,39],[122,40],[125,39],[127,35],[129,36],[129,42],[133,43],[138,46],[141,52],[141,58],[150,59],[156,58],[156,52],[163,58],[162,61],[170,60],[180,65],[180,69],[170,70],[160,70],[150,72],[140,72],[130,72],[115,74],[105,78],[95,76],[80,73],[70,70],[60,69],[55,68],[45,68],[40,67],[45,62],[42,55],[35,48],[38,45],[36,42],[31,40]],
  // Península Arábica
  [[35,29],[38,22],[42,16],[44,13],[52,15],[55,17],[59,22],[56,25],[51,25],[48,29],[44,30],[39,32]],
  // Índia (reforço)
  [[68,24],[72,22],[73,17],[76,9],[78,8],[80,13],[82,17],[87,21],[88,24],[80,28],[74,30],[70,27]],
  // Japão
  [[130,31],[132,34],[136,34],[140,35],[141,39],[142,43],[145,44],[141,45],[139,40],[136,36],[131,34]],
  // Indonésia, Filipinas, Nova Guiné
  [[95,5],[98,2],[104,-2],[106,-6],[114,-8],[120,-9],[124,-9],[119,-5],[117,-1],[118,4],[116,6],[110,2],[104,1],[100,0]],
  [[120,6],[123,8],[126,7],[125,12],[122,17],[120,14]],
  [[131,-1],[138,-2],[146,-6],[150,-10],[143,-9],[137,-5],[132,-3]],
  // Austrália
  [[114,-22],[117,-20],[122,-18],[126,-14],[130,-12],[133,-11],[137,-12],[136,-15],[140,-17],[142,-11],[145,-15],[146,-19],[150,-22],[153,-26],[153,-31],[150,-37],[146,-39],[140,-38],[137,-35],[131,-31],[124,-33],[117,-35],[115,-33],[114,-27]],
  // Nova Zelândia
  [[172,-35],[175,-37],[178,-38],[175,-41],[171,-44],[167,-46],[170,-41]],
];
const MAPA = { x0: 130, larg: 1350, y0: 55, alt: 510, lonMin: -170, lonMax: 190, latMax: 82, latMin: -58 };
const proj = (lon, lat) => [
  MAPA.x0 + (lon - MAPA.lonMin) / (MAPA.lonMax - MAPA.lonMin) * MAPA.larg,
  MAPA.y0 + (MAPA.latMax - lat) / (MAPA.latMax - MAPA.latMin) * MAPA.alt,
];
function dentro(px, py, pol) {
  let s = false;
  for (let i = 0, j = pol.length - 1; i < pol.length; j = i++) {
    const [xi, yi] = pol[i], [xj, yj] = pol[j];
    if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) s = !s;
  }
  return s;
}
const poligonos = CONTINENTES.map(p => p.map(([lon, lat]) => proj(lon, lat)));
/* luz no mapa: mais forte nos pontos das rotas */
const CIDADES = {
  ny: proj(-74, 41), sp: proj(-46, -23), lon: proj(0, 51), lagos: proj(3, 6), dubai: proj(55, 25),
  mumbai: proj(73, 19), xangai: proj(121, 31), toq: proj(140, 36), sid: proj(151, -34), mex: proj(-99, 19), mos: proj(37, 55),
};
const luzes = [CIDADES.ny, CIDADES.lon, CIDADES.dubai, CIDADES.xangai, CIDADES.sp, CIDADES.mumbai];
let pontos = "";
const PASSO = 8.2;
for (let y = MAPA.y0; y < MAPA.y0 + MAPA.alt; y += PASSO) {
  for (let x = MAPA.x0; x < MAPA.x0 + MAPA.larg; x += PASSO) {
    if (!poligonos.some(p => dentro(x, y, p))) continue;
    const perto = Math.max(...luzes.map(([cx, cy]) => Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * 110 ** 2))));
    const fundo = 1 - Math.min(1, Math.hypot((x - 836) / 900, (y - 300) / 520)) * 0.45; // mais apagado nas bordas
    const op = Math.min(1, (0.3 + rnd() * 0.3) * fundo + perto * 0.6);
    const r = 1.05 + perto * 0.75 + rnd() * 0.35;
    pontos += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill-opacity="${op.toFixed(2)}"/>`;
  }
}

/* ---------- rotas de luz entre cidades ---------- */
const ROTAS = [["ny", "lon", -110], ["lon", "dubai", -70], ["dubai", "xangai", -80], ["ny", "sp", 40], ["sp", "lagos", -60],
  ["lagos", "dubai", -50], ["xangai", "toq", -30], ["mex", "ny", -30], ["lon", "mos", -30], ["mumbai", "sid", -60], ["dubai", "mumbai", -20]];
let rotas = "", nos = "";
for (const [a, b, curva] of ROTAS) {
  const [x1, y1] = CIDADES[a], [x2, y2] = CIDADES[b];
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 + curva;
  rotas += `<path d="M${f(x1)} ${f(y1)} Q${f(mx)} ${f(my)} ${f(x2)} ${f(y2)}"/>`;
}
for (const [x, y] of Object.values(CIDADES)) nos += `<circle cx="${f(x)}" cy="${f(y)}" r="9" fill="url(#brilho)"/><circle cx="${f(x)}" cy="${f(y)}" r="2.2" fill="#fff1c9"/>`;

/* ---------- gráfico de velas subindo à direita ---------- */
let velas = "", velasFundo = "";
const N = 36, x0v = 840, x1v = 1660;
const linhaPts = [];
for (let i = 0; i < N; i++) {
  const t = i / (N - 1), x = x0v + t * (x1v - x0v);
  const base = 590 - Math.pow(t, 1.15) * 470;                    // tendência de alta
  const ruido = Math.sin(i * 1.7) * 22 + (rnd() - 0.5) * 30;
  const topo = base + ruido, corpo = 55 + rnd() * 85, larg = 16 + t * 10;
  const alto = topo - 18 - rnd() * 25, baixo = topo + corpo + 15 + rnd() * 25;
  const op = (0.45 + t * 0.55).toFixed(2);
  velas += `<g opacity="${op}"><line x1="${f(x)}" y1="${f(alto)}" x2="${f(x)}" y2="${f(baixo)}" stroke="#c98a2b" stroke-width="1.4"/>`
    + `<rect x="${f(x - larg / 2)}" y="${f(topo)}" width="${f(larg)}" height="${f(corpo)}" rx="1.5" fill="url(#vela)" stroke="#e0a440" stroke-width=".8" stroke-opacity=".6"/></g>`;
  if (i % 3 === 0) linhaPts.push([x, topo - 30]);
  // colunas de fundo, mais largas e apagadas
  const hb = 120 + t * 330 + rnd() * 60;
  velasFundo += `<rect x="${f(x - 14)}" y="${f(900 - hb)}" width="24" height="${f(hb)}" fill="url(#colunaFundo)"/>`;
}
const linhaD = "M" + linhaPts.map(([x, y]) => `${f(x)} ${f(y)}`).join(" L");
let linhaNos = linhaPts.map(([x, y]) => `<circle cx="${f(x)}" cy="${f(y)}" r="8" fill="url(#brilho)"/><circle cx="${f(x)}" cy="${f(y)}" r="2.6" fill="#ffe9b0"/>`).join("");

/* ---------- ondas douradas (como na imagem: faixa que desce da esquerda para o meio e sobe à direita) ---------- */
/* curva por pontos de controle (Catmull-Rom vira Bézier), deslocada em y */
const curva = (pts, dy = 0, dx = 0) => {
  const p = pts.map(([x, y]) => [x + dx, y + dy]);
  let d = `M${f(p[0][0])} ${f(p[0][1])}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] || p[i], b = p[i], c = p[i + 1], e = p[i + 2] || c;
    d += ` C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)} ${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])} ${f(c[1])}`;
  }
  return d;
};
// faixa de cima: sai da esquerda alta e desce até o meio
const FAIXA_ALTA = [[-30, 440], [150, 455], [330, 520], [480, 610], [620, 670], [780, 710], [960, 740], [1180, 730]];
// faixa principal: borda dourada que corta a tela e sobe à direita
const FAIXA = [[-30, 545], [200, 540], [400, 585], [560, 650], [740, 730], [950, 770], [1180, 745], [1400, 680], [1560, 640], [1720, 620]];
// faixa de baixo, à direita
const FAIXA_BAIXA = [[640, 900], [900, 835], [1150, 800], [1380, 745], [1560, 700], [1720, 680]];
const fecha = pts => `${curva(pts)} L${W + 40} ${H + 20} L-40 ${H + 20}Z`;
let fios = "";
for (let i = 1; i <= 34; i++) fios += `<path d="${curva(FAIXA_ALTA, i * 3.2, i * 1.5)}" stroke-opacity="${(i % 8 === 0 ? 0.35 : 0.1).toFixed(2)}"/>`;
let fios2 = "";
for (let i = 1; i <= 30; i++) fios2 += `<path d="${curva(FAIXA, i * 4)}" stroke-opacity="${(i % 7 === 0 ? 0.3 : 0.07).toFixed(2)}"/>`;
let fios3 = "";
for (let i = 1; i <= 22; i++) fios3 += `<path d="${curva(FAIXA_BAIXA, -i * 4)}" stroke-opacity="${(i % 6 === 0 ? 0.3 : 0.08).toFixed(2)}"/>`;

/* ---------- logo Ankorix ----------
   A com a perna esquerda dourada e a direita preta, três barras subindo por dentro
   e um anel dourado em volta. Desenhada numa caixa de 120 x 100.
   A mesma função gera css/ankorix.svg (logo do app) e o A do fundo, das moedas e do cartão. */
const M_ESQ = "M50 7 Q59 3 67 7 L35 91 L11 91 Z";
const M_DIR = "M57 7 L71 7 L109 91 L85 91 Z";
const M_BARRAS = [[44, 82, 7, 9], [54, 75, 7, 16], [64, 66, 7, 25]];
const M_ANEL = 'transform="rotate(-20 60 54)"';
const DEFS_MARCA = `
  <linearGradient id="mOuro" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0b8"/><stop offset=".3" stop-color="#f7c255"/><stop offset=".65" stop-color="#d08a20"/><stop offset="1" stop-color="#f6c45f"/></linearGradient>
  <linearGradient id="mEscuro" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5a5a5a"/><stop offset=".25" stop-color="#2a2a2a"/><stop offset="1" stop-color="#060606"/></linearGradient>
  <linearGradient id="mAnel" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#c27a18"/><stop offset=".4" stop-color="#ffe6a3"/><stop offset=".7" stop-color="#f2b544"/><stop offset="1" stop-color="#fff6d8"/></linearGradient>`;
/* anel: metade de trás antes das pernas, metade da frente depois */
const marca = (comAnel = true, sombra = true) => {
  const tras = comAnel ? `<g ${M_ANEL}><path d="M6 54 A54 15 0 0 1 114 54" fill="none" stroke="url(#mAnel)" stroke-width="3" stroke-opacity=".8"/></g>` : "";
  const frente = comAnel ? `<g ${M_ANEL}><path d="M6 54 A54 15 0 0 0 114 54" fill="none" stroke="url(#mAnel)" stroke-width="5.5" stroke-linecap="round"/>`
    + `<path d="M14 58 A54 15 0 0 0 108 58" fill="none" stroke="#fffaf0" stroke-width="1" stroke-opacity=".7"/></g>` : "";
  return tras
    + (sombra ? `<g transform="translate(2 2.5)" fill="#000" opacity=".55"><path d="${M_DIR}"/><path d="${M_ESQ}"/></g>` : "")
    + `<path d="${M_DIR}" fill="url(#mEscuro)" stroke="#8a8a8a" stroke-width=".6" stroke-opacity=".6"/>`
    + `<path d="${M_ESQ}" fill="url(#mOuro)" stroke="#fff3c8" stroke-width=".6" stroke-opacity=".7"/>`
    + M_BARRAS.map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1" fill="url(#mOuro)"/>`).join("")
    + frente;
};
/* a marca centrada em 0,0 com altura s*100 (para moedas, cartão e fundo) */
const letraA = (s, comAnel = true) => `<g transform="scale(${s / 100}) translate(-60 -50)">${marca(comAnel)}</g>`;

/* A grande da direita: brilho atrás, a marca grande e estrelinhas no anel */
const estrela = (x, y, R, op = 1) =>
  `<path d="M${f(x)} ${f(y - R)} Q${f(x)} ${f(y)} ${f(x + R)} ${f(y)} Q${f(x)} ${f(y)} ${f(x)} ${f(y + R)} Q${f(x)} ${f(y)} ${f(x - R)} ${f(y)} Q${f(x)} ${f(y)} ${f(x)} ${f(y - R)}Z" fill="#fffaf0" opacity="${op}"/>`;
const emblemaA = () => {
  const s = 3.4, rot = -20 * Math.PI / 180;
  // pontos do anel da frente, já girado e escalado
  const ponto = a => {
    const x = 54 * Math.cos(a), y = 15 * Math.sin(a);
    return [s * (x * Math.cos(rot) - y * Math.sin(rot)), s * (x * Math.sin(rot) + y * Math.cos(rot) + 4)];
  };
  let estrelas = "";
  for (const [a, R, op] of [[0.35, 9, 0.8], [1.2, 12, 0.95], [2.2, 8, 0.7]]) {
    const [x, y] = ponto(a);
    estrelas += `<circle cx="${f(x)}" cy="${f(y)}" r="${R * 2.4}" fill="url(#brilho)" opacity=".8"/>` + estrela(x, y, R, op);
  }
  const [px, py] = ponto(0);
  return `
  <g transform="scale(${s}) translate(-60 -50)" opacity=".55" filter="url(#desfoqueForte)"><path d="${M_ESQ}" fill="#ff9d1c"/></g>
  <g transform="scale(${s}) translate(-60 -50)" filter="url(#luz)">${marca()}</g>
  ${estrelas}
  <circle cx="${f(px)}" cy="${f(py)}" r="55" fill="url(#brilho)"/>${estrela(px, py, 30)}${estrela(px, py, 12)}`;
};

/* ---------- moedas ---------- */
/* serrilhado da borda da moeda: riscos finos no lado de baixo */
const serrilha = (r, alto, passo = 9) => {
  let d = "";
  for (let a = 8; a < 180; a += passo) d += `M${f(r * Math.cos(a * Math.PI / 180))} 0v${f(alto)}`;
  return `<path d="${d}" stroke="#2a1803" stroke-width="1" stroke-opacity=".55"/>`;
};
/* moeda inclinada: borda grossa, aro dourado claro, campo escuro com o A em relevo e reflexo */
const moeda = (x, y, r, inclina, gira) => {
  const ry = f(r * inclina), esp = f(r * 0.16), e = k => f(r * k), ey = k => f(r * inclina * k);
  return `<g transform="translate(${x} ${y}) rotate(${gira})" filter="url(#sombraMoeda)">
    <g transform="translate(0 ${esp}) scale(1 ${inclina})"><circle r="${r}" fill="#3a2205"/></g>
    <rect x="${-r}" y="0" width="${2 * r}" height="${esp}" fill="url(#ladoPilha)"/>
    <g transform="scale(1 ${inclina})">${serrilha(r, esp / inclina, 6)}</g>
    <ellipse rx="${r}" ry="${ry}" fill="url(#aroMoeda)"/>
    <ellipse rx="${e(0.83)}" ry="${ey(0.83)}" fill="url(#campoMoeda)"/>
    <ellipse rx="${e(0.83)}" ry="${ey(0.83)}" fill="none" stroke="#2a1803" stroke-width="${f(Math.max(1, r * 0.03))}" stroke-opacity=".8"/>
    <ellipse rx="${e(0.95)}" ry="${ey(0.95)}" fill="none" stroke="#fff0c0" stroke-width="1" stroke-opacity=".5"/>
    <g transform="scale(1 ${inclina}) rotate(${-gira * 0.4})">${letraA(r * 1.15, false)}</g>
    <ellipse rx="${r}" ry="${ry}" fill="url(#reflexo)"/>
  </g>`;
};

const pilha = (x, yBase, n, r) => {
  let g = "";
  for (let i = 0; i < n; i++) {
    const y = yBase - i * 13;
    g += `<g transform="translate(${x} ${y})"><rect x="${-r}" y="-6" width="${2 * r}" height="13" fill="url(#ladoPilha)"/>`
      + `<g transform="translate(0 -6)">${serrilha(r, 13, 6)}</g>`
      + `<ellipse rx="${r}" ry="${f(r * 0.22)}" cy="-6" fill="url(#aroMoeda)"/>`
      + `<ellipse rx="${f(r * 0.82)}" ry="${f(r * 0.18)}" cy="-6" fill="none" stroke="#7a4a0e" stroke-width="1" stroke-opacity=".6"/>`
      + `<line x1="${-r}" y1="7" x2="${r}" y2="7" stroke="#2a1803" stroke-width="1"/></g>`;
  }
  return g;
};

/* ---------- brilhos soltos ---------- */
let faiscas = "";
for (let i = 0; i < 60; i++) {
  const x = rnd() * W, y = rnd() * H, r = 1 + rnd() * 2.6;
  faiscas += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 3)}" fill="url(#brilho)" opacity="${(0.25 + rnd() * 0.6).toFixed(2)}"/>`;
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">
<!-- Fundo do Ankorix: preto e dourado, todo em vetor. Gerado por testes/gerar-fundo-login.js -->
<defs>
  <radialGradient id="ceu" cx=".5" cy=".38" r=".85"><stop offset="0" stop-color="#0f0a03"/><stop offset=".55" stop-color="#080502"/><stop offset="1" stop-color="#000"/></radialGradient>
  <radialGradient id="brilho"><stop offset="0" stop-color="#ffd27a" stop-opacity="1"/><stop offset=".35" stop-color="#f5a623" stop-opacity=".55"/><stop offset="1" stop-color="#f5a623" stop-opacity="0"/></radialGradient>
  <radialGradient id="halo"><stop offset="0" stop-color="#ffb43c" stop-opacity=".55"/><stop offset=".5" stop-color="#c46d0c" stop-opacity=".15"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
  <linearGradient id="ouro" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0b8"/><stop offset=".3" stop-color="#f2b544"/><stop offset=".6" stop-color="#b8741a"/><stop offset="1" stop-color="#ffd88a"/></linearGradient>
  <linearGradient id="ouroEscuro" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7a4a0e"/><stop offset="1" stop-color="#4a2a05"/></linearGradient>
  <linearGradient id="ouroMoeda" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe9a8"/><stop offset=".35" stop-color="#e9a73a"/><stop offset=".7" stop-color="#a8650f"/><stop offset="1" stop-color="#f6c45f"/></linearGradient>
  <linearGradient id="ouroA" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0b0"/><stop offset=".35" stop-color="#f4b642"/><stop offset=".7" stop-color="#b56d12"/><stop offset="1" stop-color="#e9a43a"/></linearGradient>
  <linearGradient id="aroMoeda" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff2c0"/><stop offset=".3" stop-color="#f0b54a"/><stop offset=".65" stop-color="#9a5c10"/><stop offset="1" stop-color="#f2c060"/></linearGradient>
  <radialGradient id="campoMoeda" cx=".35" cy=".3" r=".85"><stop offset="0" stop-color="#9a6216"/><stop offset=".55" stop-color="#5c360a"/><stop offset="1" stop-color="#2a1803"/></radialGradient>
  <radialGradient id="reflexo" cx=".3" cy=".22" r=".55"><stop offset="0" stop-color="#fffbe8" stop-opacity=".55"/><stop offset=".5" stop-color="#fff3c8" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  <linearGradient id="ladoPilha" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5a3608"/><stop offset=".25" stop-color="#f3bf58"/><stop offset=".55" stop-color="#9c5e10"/><stop offset=".85" stop-color="#e8aa45"/><stop offset="1" stop-color="#4a2c06"/></linearGradient>
  <linearGradient id="vela" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d79736" stop-opacity=".85"/><stop offset="1" stop-color="#3a2206" stop-opacity=".3"/></linearGradient>
  <linearGradient id="colunaFundo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a5713" stop-opacity=".28"/><stop offset="1" stop-color="#8a5713" stop-opacity="0"/></linearGradient>
  <linearGradient id="fita" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffcf6e" stop-opacity=".9"/><stop offset=".06" stop-color="#b8731a" stop-opacity=".55"/><stop offset=".3" stop-color="#2a1803" stop-opacity=".95"/><stop offset="1" stop-color="#000"/></linearGradient>
  <linearGradient id="fita2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd98a" stop-opacity=".8"/><stop offset=".08" stop-color="#7a470c" stop-opacity=".5"/><stop offset=".4" stop-color="#120a02" stop-opacity=".95"/><stop offset="1" stop-color="#000"/></linearGradient>
  <linearGradient id="cartao" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#262321"/><stop offset=".45" stop-color="#0d0c0b"/><stop offset="1" stop-color="#050403"/></linearGradient>
  <linearGradient id="chao" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".85"/></linearGradient>
  <filter id="luz" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="luzForte" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="7" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="sombraMoeda" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="0" dy="6" stdDeviation="6" flood-color="#000" flood-opacity=".7"/><feDropShadow dx="0" dy="0" stdDeviation="8" flood-color="#ffb43c" flood-opacity=".35"/></filter>
${DEFS_MARCA}
  <filter id="desfoque"><feGaussianBlur stdDeviation="3"/></filter>
  <filter id="desfoqueForte" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="22"/></filter>
  <linearGradient id="ouroA2" x1="0" y1="0" x2=".7" y2="1"><stop offset="0" stop-color="#fff3c0"/><stop offset=".22" stop-color="#f7c255"/><stop offset=".5" stop-color="#d58b22"/><stop offset=".75" stop-color="#9c5a0d"/><stop offset="1" stop-color="#f0b448"/></linearGradient>
  <linearGradient id="raioLuz" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff8e0" stop-opacity="0"/><stop offset=".5" stop-color="#fff8e0" stop-opacity=".45"/><stop offset="1" stop-color="#fff8e0" stop-opacity="0"/></linearGradient>
  <linearGradient id="ouroFaixa" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#8a4f0a"/><stop offset=".45" stop-color="#e9a43a"/><stop offset=".85" stop-color="#ffe2a0"/><stop offset="1" stop-color="#fffaf0"/></linearGradient>
</defs>

<rect width="${W}" height="${H}" fill="url(#ceu)"/>
<circle cx="760" cy="260" r="560" fill="url(#halo)" opacity=".16"/>

<!-- mapa-múndi de pontos -->
<g fill="#f2a634">${pontos}</g>

<!-- rotas de luz -->
<g fill="none" stroke="#ffbf55" stroke-width="1.3" stroke-opacity=".75" filter="url(#luz)">${rotas}</g>
<g>${nos}</g>

<!-- linhas finas que cruzam a tela -->
<g fill="none" stroke="#d9952f" filter="url(#luz)">
  <path d="M100 0 C 60 300, 260 520, 700 560" stroke-width="1.4" stroke-opacity=".55"/>
  <path d="M150 0 C 120 260, 300 470, 760 520" stroke-width=".8" stroke-opacity=".35"/>
  <path d="M520 290 C 900 120, 1250 60, 1672 20" stroke-width="1" stroke-opacity=".4"/>
  <path d="M0 380 C 400 300, 700 230, 1100 160" stroke-width=".7" stroke-opacity=".3"/>
  <ellipse cx="1120" cy="250" rx="560" ry="150" transform="rotate(-12 1120 250)" stroke-width=".9" stroke-opacity=".35"/>
</g>

<!-- gráfico de velas -->
<g>${velasFundo}</g>
<g>${velas}</g>
<path d="${linhaD}" fill="none" stroke="#ffc65a" stroke-width="2.4" filter="url(#luzForte)"/>
<g>${linhaNos}</g>

<!-- cartão preto, em perspectiva, metade escondido atrás das ondas -->
<g transform="matrix(.888 .209 .222 .963 46 286)">
  <rect width="440" height="330" rx="24" fill="url(#cartao)"/>
  <path d="M24 0H416a24 24 0 0 1 24 24" fill="none" stroke="url(#ouro)" stroke-width="3" filter="url(#luz)"/>
  <path d="M0 300V24A24 24 0 0 1 24 0" fill="none" stroke="url(#ouro)" stroke-width="3" filter="url(#luz)"/>
  <rect x="10" y="10" width="420" height="310" rx="16" fill="none" stroke="#fff" stroke-opacity=".05"/>
  <g transform="translate(62 60)">
    <rect width="60" height="46" rx="8" fill="url(#ouroMoeda)"/>
    <g stroke="#7a4a0e" stroke-width="1.6" fill="none"><path d="M0 15h19M0 31h19M41 15h19M41 31h19M19 0v46M41 0v46M19 23h22"/></g>
  </g>
  <g transform="translate(150 83)" fill="none" stroke="#e9b04e" stroke-width="3" stroke-linecap="round">
    <path d="M0 -10a14 14 0 0 1 0 20"/><path d="M9 -17a24 24 0 0 1 0 34"/><path d="M18 -24a34 34 0 0 1 0 48"/>
  </g>
  <g transform="translate(335 140)">${letraA(62)}</g>
</g>

<!-- ondas douradas -->
<path d="${fecha(FAIXA_ALTA)}" fill="url(#fita2)"/>
<g fill="none" stroke="#e8a63e" stroke-width=".8">${fios}</g>
<path d="${curva(FAIXA_ALTA)}" fill="none" stroke="#ffcf70" stroke-width="1.8" filter="url(#luz)"/>
<path d="${fecha(FAIXA)}" fill="url(#fita)"/>
<g fill="none" stroke="#f0b04a" stroke-width=".8">${fios2}</g>
<path d="${curva(FAIXA)}" fill="none" stroke="#ffd27a" stroke-width="2.6" filter="url(#luzForte)"/>
<path d="${fecha(FAIXA_BAIXA)}" fill="#000" opacity=".7"/>
<g fill="none" stroke="#f0b04a" stroke-width=".8">${fios3}</g>
<path d="${curva(FAIXA_BAIXA)}" fill="none" stroke="#ffcf70" stroke-width="1.8" filter="url(#luz)"/>

<!-- logotipo A grande à direita, com a faixa curva brilhando -->
<g transform="translate(1398 445)">
  <ellipse rx="300" ry="170" fill="url(#halo)" opacity=".55"/>
  ${emblemaA()}
</g>

<!-- moedas soltas -->
${moeda(172, 196, 38, 0.88, -32)}
${moeda(680, 518, 48, 0.72, -14)}
${moeda(965, 615, 40, 0.64, -20)}
${moeda(318, 684, 80, 0.9, -34)}
${moeda(1590, 862, 140, 0.92, -24)}

<!-- pilhas de moedas e chão espelhado -->
<g>${pilha(66, 690, 8, 72)}${pilha(195, 745, 6, 58)}${pilha(462, 832, 4, 64)}${pilha(590, 822, 1, 56)}</g>
<g opacity=".22" transform="translate(0 1730) scale(1 -1)" filter="url(#desfoque)">${pilha(66, 880, 3, 72)}${pilha(462, 880, 2, 64)}</g>
<rect y="780" width="${W}" height="161" fill="url(#chao)"/>
<ellipse cx="520" cy="900" rx="520" ry="34" fill="url(#halo)" opacity=".35"/>

<!-- brilhos -->
<g>${faiscas}</g>
</svg>
`;
fs.writeFileSync(path.join(__dirname, "..", "css", "fundo-login.svg"), svg);
const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 100"><!-- Logo do Ankorix. Gerada por testes/gerar-fundo-login.js -->
<defs>${DEFS_MARCA}</defs>${marca()}</svg>
`;
fs.writeFileSync(path.join(__dirname, "..", "css", "ankorix.svg"), logo);
console.log("css/fundo-login.svg", (svg.length / 1024).toFixed(0) + " KB");

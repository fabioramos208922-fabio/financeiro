/* Gera a logo (css/alivio.svg) e o fundo do app e do login (css/fundo-alivio.svg) do Alívio.
   Tema: azul-piscina calmo sobre fundo petróleo escuro. Rodar: node testes/gerar-marca-alivio.js */
const fs = require("fs"), path = require("path");
const pasta = path.join(__dirname, "..", "css");

/* Logo: uma folha que sobe (alívio, respiro) com a nervura em forma de gráfico subindo. */
const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 100"><!-- Logo do Alívio. Gerada por testes/gerar-marca-alivio.js -->
<defs>
  <linearGradient id="fo" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#1d8fa3"/><stop offset=".5" stop-color="#4fd1e0"/><stop offset="1" stop-color="#cff7fb"/></linearGradient>
</defs>
<path d="M22 88C18 52 44 22 104 10C108 58 80 88 22 88Z" fill="url(#fo)"/>
<path d="M28 82L48 64L60 70L90 26" fill="none" stroke="#04252c" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>
<circle cx="90" cy="26" r="6" fill="#04252c" opacity=".85"/>
</svg>
`;
fs.writeFileSync(path.join(pasta, "alivio.svg"), logo);

/* Fundo: petróleo escuro com ondas suaves de luz azul-piscina e uma grade de pontos bem fraca. */
const W = 1600, H = 900;
let pontos = "";
for (let y = 30; y < H; y += 36) for (let x = 30; x < W; x += 36) {
  const d = Math.hypot(x - W * 0.7, y - H * 0.35) / W;
  const a = Math.max(0, 0.22 - d * 0.28);
  if (a > 0.02) pontos += `<circle cx="${x}" cy="${y}" r="1.4" fill="#a5eef6" opacity="${a.toFixed(2)}"/>`;
}
/* onda suave: soma de dois senos, desenhada ponto a ponto */
const onda = (y0, amp, fase, cor, op, larg) => {
  const pts = [];
  for (let x = 0; x <= W; x += 8) pts.push(`${x} ${(y0 + amp * Math.sin(x / 260 + fase) + amp * 0.35 * Math.sin(x / 95 + fase * 2)).toFixed(1)}`);
  return `<path d="M${pts.join(" L")}" fill="none" stroke="${cor}" stroke-width="${larg}" opacity="${op}" stroke-linecap="round" stroke-linejoin="round"/>`;
};
const fundo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice"><!-- Fundo do Alívio. Gerado por testes/gerar-marca-alivio.js -->
<defs>
  <radialGradient id="g1" cx=".72" cy=".3" r=".6"><stop offset="0" stop-color="#0f5562"/><stop offset=".55" stop-color="#072a33"/><stop offset="1" stop-color="#020c10"/></radialGradient>
  <radialGradient id="g2" cx=".15" cy=".9" r=".5"><stop offset="0" stop-color="#1d8fa3" stop-opacity=".28"/><stop offset="1" stop-color="#1d8fa3" stop-opacity="0"/></radialGradient>
  <filter id="b"><feGaussianBlur stdDeviation="6"/></filter>
</defs>
<rect width="${W}" height="${H}" fill="url(#g1)"/>
<rect width="${W}" height="${H}" fill="url(#g2)"/>
${pontos}
<g filter="url(#b)">${onda(600, 55, 0, "#4fd1e0", 0.35, 6)}${onda(660, 70, 1.2, "#5fd6a4", 0.18, 10)}</g>
${onda(600, 55, 0, "#a5eef6", 0.55, 1.6)}${onda(630, 62, 0.5, "#4fd1e0", 0.3, 1.2)}${onda(670, 70, 1.2, "#5fd6a4", 0.22, 1.2)}${onda(720, 50, 2, "#4fd1e0", 0.15, 1)}
</svg>
`;
fs.writeFileSync(path.join(pasta, "fundo-alivio.svg"), fundo);
console.log("css/alivio.svg e css/fundo-alivio.svg", (fundo.length / 1024).toFixed(0) + " KB");

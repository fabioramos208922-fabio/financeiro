/* Gera a logo (css/alivio.svg) e o fundo do app e do login (css/fundo-alivio.svg) do Alívio.
   Logo "A · folha refinada": folha com brilho e a nervura virando um gráfico com seta de crescimento.
   Fundo "aurora azul e verde": manchas de luz desfocadas, curvas finas paralelas (respiração) e vinheta.
   Rodar: node testes/gerar-marca-alivio.js */
const fs = require("fs"), path = require("path");
const pasta = path.join(__dirname, "..", "css");

const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><!-- Logo do Alívio. Gerada por testes/gerar-marca-alivio.js -->
<defs>
  <linearGradient id="f" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#0f7d92"/><stop offset=".55" stop-color="#3fc6d8"/><stop offset="1" stop-color="#c9f6fb"/></linearGradient>
  <linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>
</defs>
<path d="M14 88C10 50 38 16 90 8c6 44-20 80-76 80Z" fill="url(#f)"/>
<path d="M18 80C16 52 40 24 80 15C62 26 40 46 18 80Z" fill="url(#b)"/>
<path d="M22 80l17-17 10 7 25-33" fill="none" stroke="#032a33" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M62 35h13v13" fill="none" stroke="#032a33" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;
fs.writeFileSync(path.join(pasta, "alivio.svg"), logo);

const W = 1600, H = 1000;
const curvas = [];
for (let i = 0; i < 9; i++) {
  const y0 = 560 + i * 34, amp = 40 + i * 7, f = i * 0.35, pts = [];
  for (let x = -20; x <= W + 20; x += 10) pts.push(`${x} ${(y0 + amp * Math.sin(x / 300 + f) + amp * 0.3 * Math.sin(x / 120 + f * 1.7)).toFixed(1)}`);
  curvas.push(`<path d="M${pts.join(" L")}" fill="none" stroke="${i % 3 === 0 ? "#8ee9f3" : "#4fd1e0"}" stroke-width="${i % 3 === 0 ? 2 : 1.2}" opacity="${(0.7 - i * 0.06).toFixed(3)}"/>`);
}
const fundo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice"><!-- Fundo do Alívio. Gerado por testes/gerar-marca-alivio.js -->
<defs>
  <linearGradient id="f0" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#05202a"/><stop offset="1" stop-color="#020b0f"/></linearGradient>
  <filter id="brilho" x="-10%" y="-50%" width="120%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>
  <filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="90"/></filter>
  <radialGradient id="vin" cx=".5" cy=".45" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient>
  <linearGradient id="fade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".2"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity=".35"/></linearGradient>
  <mask id="m"><rect width="${W}" height="${H}" fill="url(#fade)"/></mask>
</defs>
<rect width="${W}" height="${H}" fill="url(#f0)"/>
<g filter="url(#blur)"><ellipse cx="1180" cy="250" rx="520" ry="260" fill="#1fb6c9" opacity=".55"/><ellipse cx="300" cy="830" rx="520" ry="240" fill="#2fbf8f" opacity=".45"/><ellipse cx="820" cy="560" rx="320" ry="160" fill="#4fd1e0" opacity=".2"/></g>
<g mask="url(#m)"><g filter="url(#brilho)" opacity=".8">${curvas[0]}</g>${curvas.join("")}</g>
<rect width="${W}" height="${H}" fill="url(#vin)"/>
</svg>
`;
fs.writeFileSync(path.join(pasta, "fundo-alivio.svg"), fundo);
console.log("css/alivio.svg e css/fundo-alivio.svg", (fundo.length / 1024).toFixed(0) + " KB");

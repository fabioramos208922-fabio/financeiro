/* Gráficos em SVG: saldo diário, barras por semana e barras horizontais. */
function niceStep(s) {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(s, 1)))), f = s / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

function compact(v) {
  const a = Math.abs(v);
  return (v < 0 ? "−" : "") + (a >= 1000
    ? (a / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mil"
    : a.toLocaleString("pt-BR"));
}

function textoSVG(x, y, txt, { anchor = "middle", size = 11, fill = "var(--muted)", peso = 400 } = {}) {
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" font-weight="${peso}" fill="${fill}">${txt}</text>`;
}

/* Largura real disponível; painéis escondidos usam a do conteúdo. */
function larguraGrafico(box) {
  return Math.max(300, Math.min(1300, box.clientWidth || $("main").clientWidth - 104));
}

/* Inclinações para uma curva suave que não passa do máximo nem do mínimo real. */
function inclinacoes(pts) {
  const s = pts.slice(1).map((p, k) => (p.v - pts[k].v) / (p.i - pts[k].i));
  return pts.map((p, k) => {
    const a = s[k - 1], b = s[k];
    if (a === undefined) return b || 0;
    if (b === undefined) return a;
    return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  });
}

/* ---------- saldo dia a dia ---------- */
function desenharSaldo(sel, ser, H = 290) {
  const W = larguraGrafico($(sel));
  const box = $(sel);
  const idx = ser.map((p, i) => ({ ...p, i })).filter(p => p.v !== null);
  if (idx.length < 2) {
    box.desenhar = null;
    box.innerHTML = vazio("Ainda não há dias suficientes para desenhar o gráfico.");
    return;
  }
  const estreito = W < 520, L = estreito ? 56 : 82, R = 26, T = 46, B = 30, n = ser.length;
  // o zero fica sempre no meio da altura: saldo positivo acima dele, negativo abaixo
  const maior = Math.max(100, ...idx.map(p => Math.abs(p.v) * 1.08)), step = niceStep(maior / 4);
  const hi = Math.ceil(maior / step) * step, lo = -hi;
  const x = i => L + (W - L - R) * i / (n - 1);
  const y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const cor = v => (v < 0 ? "var(--saldo-neg)" : "var(--saldo-pos)");
  const id = "grad-" + sel.slice(1);
  const y0 = y(0);
  // azul acima de zero e vermelho abaixo, trocando exatamente na altura do zero
  const zero = (y0 - T) / (H - T - B);
  const zeroLinha = zero + 2 / (H - T - B); // saldo zero é azul: só abaixo dele fica vermelho
  const degrade = (nome, paradas) => `<linearGradient id="${nome}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${T}" y2="${H - B}">${paradas
    .map(([o, c, op]) => `<stop offset="${o}" style="stop-color:var(--saldo-${c})" stop-opacity="${op}"/>`).join("")}</linearGradient>`;

  let g = "";
  for (let v = lo; v <= hi + 1e-6; v += step) {
    const zeroAqui = Math.abs(v) < 1e-6, rot = zeroAqui ? "0" : compact(Math.abs(v));
    g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="${zeroAqui ? "zero" : "grade"}"${zeroAqui ? ' stroke-dasharray="6 4"' : ""}/>`
      + textoSVG(L - 10, y(v) + 4, (v < -1e-6 ? "−" : "") + (estreito ? "" : "R$ ") + rot, { anchor: "end" });
  }
  // datas em intervalos iguais, sempre com o último dia
  const passo = Math.max(1, Math.ceil((n - 1) / Math.max(1, Math.min(9, Math.floor((W - L) / 80))))), datas = [];
  for (let i = 0; i < n; i += passo) datas.push(i);
  if (n - 1 - datas[datas.length - 1] < passo * 0.7 && datas.length > 1) datas.pop();
  if (datas[datas.length - 1] !== n - 1) datas.push(n - 1);
  for (const i of datas) {
    g += `<line x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${H - B}" class="grade"/>` + textoSVG(x(i), H - 8, dBR(ser[i].d));
  }
  const h = ser.findIndex(p => p.d === HOJE);
  if (h >= 0) {
    g += `<line x1="${x(h)}" x2="${x(h)}" y1="${T - 6}" y2="${H - B}" stroke="var(--muted)" stroke-dasharray="2 3"/>`
      + textoSVG(x(h), T - 9, "hoje", { anchor: h > n - 2 ? "end" : "middle", fill: "var(--accent)", peso: 700 });
    if (!estreito && n - 1 - h > n * 0.2) g += textoSVG(x(h) + 26, T - 9, "estimativa →", { anchor: "start" });
  }

  const inc = inclinacoes(idx), mDe = new Map(idx.map((p, k) => [p.i, inc[k]]));
  const xy = (i, v) => x(i).toFixed(1) + " " + y(v).toFixed(1);
  const path = a => a.map((p, k) => {
    if (!k) return "M" + xy(p.i, p.v);
    const o = a[k - 1], t = (p.i - o.i) / 3;
    return "C" + [xy(o.i + t, o.v + mDe.get(o.i) * t), xy(p.i - t, p.v - mDe.get(p.i) * t), xy(p.i, p.v)].join(" ");
  }).join(" ");
  const linha = path(idx), fechada = `${linha} L${x(idx[idx.length - 1].i)} ${y0} L${x(idx[0].i)} ${y0} Z`;
  g += `<g clip-path="url(#${id}-corte)"><path d="${fechada}" fill="url(#${id})"/>
    <path d="${linha}" fill="none" stroke="url(#${id}-linha)" stroke-width="7" opacity=".55" filter="url(#${id}-brilho)"/>
    <path d="${linha}" fill="none" stroke="url(#${id}-linha)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>`;
  // um ponto em cada dia em que o dinheiro se mexeu; onde nada muda, a linha fica parada
  const raio = estreito || n > 45 ? 2.4 : 3.4;
  g += idx.filter((p, k) => k && k < idx.length - 1 && p.v !== idx[k - 1].v && (!p.proj || p.e || p.s))
    .map(p => `<circle cx="${x(p.i)}" cy="${y(p.v)}" r="${raio}" fill="#fff" stroke="${cor(p.v)}" stroke-width="1.6"/>`).join("");
  g += '</g><g class="marcos">';
  const agora = idx.find(p => p.d === HOJE);
  if (agora && agora !== idx[idx.length - 1]) {
    g += `<circle class="pulso" cx="${x(agora.i)}" cy="${y(agora.v)}" r="5" fill="${cor(agora.v)}"/>`
      + `<circle cx="${x(agora.i)}" cy="${y(agora.v)}" r="5" fill="${cor(agora.v)}" stroke="var(--surface)" stroke-width="2"/>`;
  }

  const ponto = (p, c) => `<circle cx="${x(p.i)}" cy="${y(p.v)}" r="5" fill="${c}" stroke="var(--surface)" stroke-width="2"/>`;
  const min = idx.reduce((a, p) => (p.v < a.v ? p : a)), ult = idx[idx.length - 1];
  if (min.v < 0 && min.v !== ult.v && ult.i - min.i > n * 0.15) {
    const anchor = min.i < n * 0.1 ? "start" : min.i > n * 0.9 ? "end" : "middle";
    const cabeEmbaixo = y(min.v) + 18 < H - B;
    g += ponto(min, "var(--saldo-neg)")
      + textoSVG(x(min.i), y(min.v) + (cabeEmbaixo ? 18 : -10), fmt(min.v), { anchor, size: 11.5, fill: "var(--saldo-neg)", peso: 700 });
  }
  // saldo no fim do período, em destaque
  const rotUlt = fmt(ult.v), larg = rotUlt.length * 7.6 + 22, bx = Math.min(x(ult.i) - larg / 2, W - larg - 2);
  const by = ult.v < 0 && y(ult.v) + 42 < H - B ? y(ult.v) + 16 : y(ult.v) - 42; // balão do lado de fora da linha
  g += `<circle cx="${x(ult.i)}" cy="${y(ult.v)}" r="11" fill="${cor(ult.v)}" opacity=".35"/><circle cx="${x(ult.i)}" cy="${y(ult.v)}" r="5.5" fill="#fff" stroke="${cor(ult.v)}" stroke-width="2.5"/>
    <rect x="${bx}" y="${by}" width="${larg}" height="26" rx="8" class="balao" stroke="${cor(ult.v)}"/>`
    + textoSVG(bx + larg / 2, by + 17.5, rotUlt, { size: 13, fill: "#fff", peso: 700 }) + "</g>";

  box.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Saldo dia a dia">
    <defs>${degrade(id, [[0, "pos", 0.75], [zero, "pos", 0.14], [zero, "neg", 0.14], [1, "neg", 0.75]])}${degrade(id + "-linha", [[0, "pos", 1], [zeroLinha, "pos", 1], [zeroLinha, "neg", 1], [1, "neg", 1]])}<filter id="${id}-brilho" filterUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><feGaussianBlur stdDeviation="5"/></filter><clipPath id="${id}-corte"><rect class="corte" x="${L - 4}" y="0" width="${W - L - R + 8}" height="${H}"/></clipPath></defs>
    ${g}
    <g class="guia" style="display:none"><circle r="11" opacity=".18"/><circle r="5" stroke="var(--surface)" stroke-width="2"/></g>
    <line class="hl" y1="${T}" y2="${H - B}" stroke="var(--ink)" stroke-opacity=".25" style="display:none"/>
    <circle class="hd" r="4.5" stroke="var(--surface)" stroke-width="2" style="display:none"/>
    <rect x="${L}" y="0" width="${W - L - R}" height="${H}" fill="transparent"/></svg><div class="tip"></div>`;

  /* a linha percorre o período, do primeiro ao último dia */
  box.assinatura = JSON.stringify(ser);
  box.desenhar = () => {
    const desenho = box.querySelector("svg"), corte = desenho.querySelector(".corte");
    const guia = desenho.querySelector(".guia"), marcos = desenho.querySelector(".marcos");
    const vez = box.vez = (box.vez || 0) + 1;
    const a = idx[0].i, b = idx[idx.length - 1].i;
    marcos.classList.add("oculto");
    quadros(2000, t => {
      const s = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2, pos = a + (b - a) * s;
      let k = idx.findIndex(p => p.i >= pos);
      if (k < 0) k = idx.length - 1;
      const q = idx[k], p = idx[Math.max(0, k - 1)];
      const d = q.i - p.i, f = d ? (pos - p.i) / d : 1, f2 = f * f, f3 = f2 * f;
      const v = p.v * (2 * f3 - 3 * f2 + 1) + q.v * (3 * f2 - 2 * f3)
        + d * (mDe.get(p.i) * (f3 - 2 * f2 + f) + mDe.get(q.i) * (f3 - f2));
      corte.setAttribute("width", t === 1 ? W - L - R + 8 : Math.max(0, x(pos) - L + 4));
      guia.setAttribute("transform", `translate(${x(pos)} ${y(v)})`);
      guia.style.display = t === 1 ? "none" : "";
      guia.querySelectorAll("circle").forEach(c => c.setAttribute("fill", cor(v)));
      if (t === 1) marcos.classList.remove("oculto");
    }, () => desenho.isConnected && box.vez === vez);
  };

  /* dica ao passar o mouse ou o dedo */
  const svg = box.querySelector("svg"), tip = box.querySelector(".tip");
  const regua = svg.querySelector(".hl"), marca = svg.querySelector(".hd");
  const mostrar = ev => {
    const r = svg.getBoundingClientRect(), escala = W / r.width;
    const px = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left) * escala;
    const i = Math.max(0, Math.min(n - 1, Math.round((px - L) / (W - L - R) * (n - 1))));
    const p = ser[i];
    if (p.v === null) return;
    regua.setAttribute("x1", x(i));
    regua.setAttribute("x2", x(i));
    marca.setAttribute("cx", x(i));
    marca.setAttribute("cy", y(p.v));
    marca.setAttribute("fill", cor(p.v));
    regua.style.display = marca.style.display = "";
    tip.innerHTML = `${SEM_L[wd(p.d)]}, ${dLong(p.d)}${p.proj ? " (previsto)" : p.d === HOJE ? " (hoje)" : ""}<br><b style="color:${cor(p.v)}">${fmt(p.v)}</b>`
      + (p.e ? `<br>entra ${fmt(p.e)}` : "") + (p.s ? `<br>sai ${fmt(p.s)}` : "")
      + (p.re || p.rs ? `<br>ritmo do dia: ${fmtSinal(arred(p.re - p.rs))}` : "");
    tip.style.display = "block";
    const meia = tip.offsetWidth / 2; // não deixa sair do cartão
    tip.style.left = Math.max(meia, Math.min(r.width - meia, x(i) / escala)) + "px";
    tip.style.top = y(p.v) / escala + "px";
  };
  const esconder = () => { tip.style.display = regua.style.display = marca.style.display = "none"; };
  svg.addEventListener("mousemove", mostrar);
  svg.addEventListener("touchmove", mostrar, { passive: true });
  svg.addEventListener("mouseleave", esconder);
  svg.addEventListener("touchend", esconder);
}

/* ---------- entradas e saídas por semana ---------- */
function chartSemanas(itens, mk) {
  const ini = mk + "-01", fim = endOfMonth(ini), sem = [];
  for (let d = ini; d <= fim; d = addDays(d, 7)) {
    const f = addDays(d, 6);
    sem.push({ d, f: f > fim ? fim : f, e: 0, s: 0 });
  }
  for (const l of itens) {
    if (l.status !== "realizado" || monthKey(l.data) !== mk) continue;
    sem.find(x => l.data <= x.f)[ehEntrada(l) ? "e" : "s"] += l.valor;
  }
  const W = larguraGrafico($("#chartSem")), H = 260, L = 58, B = 30, T = 12;
  const max = Math.max(1, ...sem.flatMap(w => [w.e, w.s])), step = niceStep(max / 4), topo = Math.ceil(max / step) * step;
  const y = v => T + (H - T - B) * (1 - v / topo), gw = (W - L - 10) / sem.length, bw = Math.min(24, gw * 0.32);
  let g = "";
  for (let v = 0; v <= topo + 1e-6; v += step) {
    g += `<line x1="${L}" x2="${W - 10}" y1="${y(v)}" y2="${y(v)}" class="${v ? "grade" : "zero"}"/>` + textoSVG(L - 8, y(v) + 4, compact(v), { anchor: "end" });
  }
  sem.forEach((w, i) => {
    const cx = L + gw * i + gw / 2, periodo = `${dBR(w.d)}–${dBR(w.f)}`;
    const barra = (x, v, cor, nome) => `<rect class="coluna" style="animation-delay:${i * 90}ms" x="${x}" y="${y(v)}" width="${bw}" height="${y(0) - y(v)}" rx="4" fill="${cor}"><title>${nome} ${periodo}: ${fmt(v)}</title></rect>`;
    g += barra(cx - bw - 1, w.e, "var(--in-fill)", "Entradas") + barra(cx + 1, w.s, "var(--out-fill)", "Saídas") + textoSVG(cx, H - 10, gw < 85 ? dBR(w.d) : periodo);
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Entradas e saídas por semana">${g}</svg>`;
}

/* ---------- barras horizontais ---------- */
function bars(obj, labels) {
  const ent = Object.entries(obj).sort((a, b) => b[1] - a[1]);
  if (!ent.length) return vazio("Nada lançado ainda.");
  const max = Math.max(1, ent[0][1]), total = ent.reduce((a, e) => a + e[1], 0) || 1;
  return ent.map(([k, v], i) => {
    return `<div class="bar"><span class="nm">${esc(labels[k] || k)}</span>
      <span class="tr"><span class="fl" style="animation-delay:${i * 70}ms;width:${(v / max * 100).toFixed(1)}%"></span></span>
      <span class="vl">${fmt(v)}<small>${Math.round(v / total * 100)}%</small></span></div>`;
  }).join("");
}

/* Aba Lançamentos e formulário de lançamento. */
function linhaLanc(l) {
  const previsto = l.status === "previsto", entrada = ehEntrada(l);
  return `<tr class="${previsto ? "prev" : ""}">
    <td>${esc(l.desc || "—")}${l.parcela ? ` <span class="chip mut">${esc(l.parcela)}</span>` : ""}${nomeContato(l) ? `<br><span class="small muted">${esc(nomeContato(l))}</span>` : ""}${l.origem === "extrato" ? ' <span class="chip mut">extrato</span>' : ""}</td>
    <td>${chipCls(l)}</td>
    <td>${previsto ? `<span class="chip warn">${entrada ? "a receber" : "a pagar"}</span>` : '<span class="small muted">feito</span>'}</td>
    <td class="r num ${classeValor(entrada)}" style="font-weight:600;white-space:nowrap">${fmtSinal(signed(l))}</td>
    <td class="r" style="white-space:nowrap">${previsto ? botaoBaixa(l) + " " : ""}<button class="btn sm ghost" data-edit="${esc(l.id)}">Editar</button></td></tr>`;
}

function renderLanc() {
  if (!cfg) return;
  if (!$("#flMes").value) $("#flMes").value = monthKey(HOJE);
  const mk = $("#flMes").value, tipo = $("#flTipo").value, status = $("#flStatus").value, busca = norm($("#flBusca").value), cat = $("#flCat").value;
  const list = allItens()
    .filter(l => monthKey(l.data) === mk && (!tipo || l.tipo === tipo) && (!status || l.status === status) && (!cat || (ehEntrada(l) ? "e-" + l.forma : "s-" + l.cat) === cat) && (!busca || norm(l.desc + " " + nomeContato(l)).includes(busca)))
    .sort((a, b) => b.data.localeCompare(a.data) || a.tipo.localeCompare(b.tipo));
  const porDia = {};
  for (const l of list) porDia[l.data] = (porDia[l.data] || 0) + signed(l);

  let html = "", dia = null;
  for (const l of list) {
    if (l.data !== dia) {
      dia = l.data;
      const v = porDia[dia];
      html += `<tr class="day"><td colspan="3">${SEM_L[wd(dia)]}, ${dLong(dia)}${dia === HOJE ? " · hoje" : ""}</td><td class="r ${classeValor(v >= 0)}">${fmtSinal(v)}</td><td></td></tr>`;
    }
    html += linhaLanc(l);
  }
  $("#tbLanc").innerHTML = html || `<tr><td colspan="5" class="empty">Nenhum lançamento neste mês com esses filtros.</td></tr>`;

  const e = soma(list.filter(ehEntrada)), s = soma(list.filter(l => !ehEntrada(l)));
  $("#lancTot").innerHTML = tile("Lançamentos", list.length, "no filtro atual") + tile("Entradas", contar(e), "", "pos")
    + tile("Saídas", contar(s), "", "neg") + tile("Diferença", contar(e - s), "", classeValor(e - s >= 0));
}

const opcoesFiltro = (pre, o) => Object.entries(o).map(([k, v]) => `<option value="${pre}-${k}">${v}</option>`).join("");
function montarFiltroCat() {
  montarListas();
  const atual = $("#flCat").value;
  $("#flCat").innerHTML = `<option value="">Todas</option><optgroup label="Entradas">${opcoesFiltro("e", FORMAS)}</optgroup><optgroup label="Saídas">${opcoesFiltro("s", CATS)}</optgroup>`;
  $("#flCat").value = atual;
  if ($("#flCat").selectedIndex < 0) $("#flCat").value = "";
}
["#flMes", "#flTipo", "#flStatus", "#flCat"].forEach(s => $(s).addEventListener("change", renderLanc));
$("#flBusca").addEventListener("input", renderLanc);

/* ---------- formulário ---------- */
let edit = null, mTipo = "entrada", mStatus = "realizado";

function atualizarForm() {
  const sel = $("#lnClass"), opcoes = mTipo === "entrada" ? FORMAS : CATS, atual = sel.value;
  sel.innerHTML = Object.entries(opcoes).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
  if (opcoes[atual]) sel.value = atual;
  $("#lnClassLb").textContent = mTipo === "entrada" ? "Forma de recebimento" : "Categoria da despesa";
  $$("#segTipo button").forEach(b => b.setAttribute("aria-pressed", b.dataset.t === mTipo));
  $$("#segStatus button").forEach(b => b.setAttribute("aria-pressed", b.dataset.s === mStatus));
  $("#lnRepWrap").style.display = !edit ? "" : "none";
  atualizarParcelas();
  atualizarDica();
}

function atualizarDica() {
  const campo = $("#lnClassTxt");
  campo.setAttribute("list", listaDe(mTipo));
  campo.value = opcoesDe(mTipo)[$("#lnClass").value] || "";
  const v = $("#lnClass").value;
  let t = "";
  if (mTipo === "entrada" && v === "credito") t = 'Venda no crédito: o dinheiro costuma cair dias depois. Para a projeção ficar certa, lance como "Vai acontecer" na data em que a maquininha repassa.';
  else if (mTipo === "entrada" && v === "fiado" && mStatus === "realizado") t = "Use quando alguém paga uma venda feita antes (fiado). Entra no caixa na data informada.";
  else if (!edit && $("#lnRep").value !== "1" && mStatus === "realizado") t = 'O que tem data até hoje entra como "já aconteceu"; o resto fica previsto e dá baixa quando pagar ou receber.';
  else if (mStatus === "previsto") t = mTipo === "entrada"
    ? 'Fica como "a receber". Quando o dinheiro entrar, clique em Recebi ou importe o extrato, que dá baixa sozinho.'
    : 'Fica como "a pagar". Quando pagar, clique em Paguei ou importe o extrato, que dá baixa sozinho.';
  if (demo) t = (t + " Na demonstração, o lançamento aparece mas não é salvo.").trim();
  $("#lnDica").textContent = t;
}

/* Outros previstos da mesma repetição, a partir desta data. */
function proximosDaSerie(l) {
  if (!l.grupo) return [];
  return allItens().filter(x => x.grupo === l.grupo && x.id !== l.id && x.status === "previsto" && x.data >= l.data);
}

function abrirLanc(l) {
  edit = l || null;
  mTipo = l ? l.tipo : "entrada";
  mStatus = l ? l.status : "realizado";
  $("#mdTitulo").textContent = l ? "Editar lançamento" : "Novo lançamento";
  $("#lnValor").value = l ? fmtCampo(l.valor) : "";
  $("#lnData").value = l ? l.data : HOJE;
  $("#lnDesc").value = (l && l.desc) || "";
  $("#lnRep").value = "1";
  $("#lnPcN").value = "10";
  $("#lnPcModo").value = "total";
  $("#lnPcEntrada").value = $("#lnPcJuros").value = $("#lnPcPrimeira").value = "";
  $("#lnPcInt").value = "m";
  $("#lnContato").value = l ? nomeContato(l) : "";
  $("#lnTodos").checked = false;
  $("#lnTodosWrap").hidden = !l || !proximosDaSerie(l).length;
  $("#lnParte").hidden = !l || l.status !== "previsto";
  $("#lnParte").textContent = l && ehEntrada(l) ? "Recebi uma parte" : "Paguei uma parte";
  atualizarForm();
  if (l) $("#lnClass").value = (ehEntrada(l) ? l.forma : l.cat) || $("#lnClass").value;
  atualizarDica();
  $("#lnExcluir").hidden = !l;
  abrirModal("#mdLanc", "#lnValor");
}

function salvarLanc(e) {
  e.preventDefault();
  usarTextoClass();
  const valor = arred(Math.abs(parseBR($("#lnValor").value))), data = $("#lnData").value;
  if (!valor) { toast("Digite um valor válido, por exemplo 150,00"); return; }
  if (!data) { toast("Escolha a data"); return; }
  if (mStatus === "realizado" && data > HOJE) { toast('Essa data ainda não chegou. Escolha "Vai acontecer" ou mude a data.'); return; }

  const { forma, cat, contatoId, ...resto } = edit || { origem: "manual", criado: Date.now() };
  const base = { ...resto, tipo: mTipo, status: mStatus, valor, desc: $("#lnDesc").value.trim() };
  base[mTipo === "entrada" ? "forma" : "cat"] = $("#lnClass").value;
  const contato = contatoPorNome($("#lnContato").value, mTipo === "entrada" ? "cliente" : "fornecedor");
  if (contato) base.contatoId = contato.id;
  if (edit) {
    const proximos = $("#lnTodos").checked ? proximosDaSerie(edit) : [];
    removeItem(edit.id);
    saveItem({ ...base, data });
    for (const p of proximos) {
      saveItem({ ...base, id: p.id, data: p.data, status: p.status, criado: p.criado, parcela: p.parcela });
    }
    toast(proximos.length ? `${proximos.length + 1} lançamentos atualizados` : "Lançamento atualizado");
  } else {
    const codigo = $("#lnRep").value;
    let lista;
    if (codigo === "pc") {
      const plano = lerParcelamento(valor, data);
      if (plano.erro) { toast(plano.erro); return; }
      lista = plano.lista;
    } else lista = gerarRepeticoes(codigo, data, valor);
    const grupo = lista.length > 1 ? uid() : undefined;
    // "Já aconteceu" com parcelas: o que já venceu entra como feito, o resto fica previsto
    for (const x of lista) saveItem({ ...base, ...x, status: mStatus === "realizado" && x.data <= HOJE ? "realizado" : "previsto", id: uid(), grupo });
    toast(lista.length > 1 ? `${lista.length} lançamentos criados, de ${dBRy(lista[0].data)} a ${dBRy(lista[lista.length - 1].data)}` : "Lançamento salvo");
  }
  fecharModal("#mdLanc");
  render();
}

/* ---------- parcelamento completo ---------- */
function lerParcelamento(valor, data) {
  const entrada = $("#lnPcEntrada").value.trim() ? Math.abs(parseBR($("#lnPcEntrada").value)) : 0;
  const juros = $("#lnPcJuros").value.trim() ? parseBR($("#lnPcJuros").value) : 0;
  if (isNaN(entrada)) return { erro: "Entrada inválida. Exemplo: 200,00" };
  if (isNaN(juros) || juros < 0) return { erro: "Juros inválidos. Exemplo: 2,5" };
  const intervalo = $("#lnPcInt").value, n = Number($("#lnPcN").value);
  // sem data escolhida: com entrada, a 1ª parcela fica um intervalo depois; sem entrada, na própria data
  const pulo = intervalo === "s" ? addDays(data, 7) : intervalo === "q" ? addDays(data, 15) : addMonths(data, 1);
  const primeira = $("#lnPcPrimeira").value || (entrada > 0 ? pulo : data);
  return planoParcelas({ valor, modo: $("#lnPcModo").value, n, entrada, juros, intervalo, data, primeira });
}

function atualizarParcelas() {
  const ligado = !edit && $("#lnRep").value === "pc";
  $("#lnParcWrap").hidden = !ligado;
  if (!ligado) return;
  const valor = arred(Math.abs(parseBR($("#lnValor").value))), data = $("#lnData").value || HOJE;
  const caixa = $("#lnPcResumo");
  if (!valor) { caixa.innerHTML = "Digite o valor para ver as parcelas."; return; }
  const p = lerParcelamento(valor, data);
  if (p.erro) { caixa.innerHTML = `<span class="pc-erro">${esc(p.erro)}</span>`; return; }
  const parcelas = p.lista.filter(x => x.parcela !== "entrada"), ent = p.lista.find(x => x.parcela === "entrada");
  const iguais = parcelas.every(x => x.valor === parcelas[0].valor);
  const cabeca = `${ent ? `Entrada de <b>${fmt(ent.valor)}</b> + ` : ""}<b>${parcelas.length}x</b> de <b>${fmt(p.parcela)}</b>${iguais ? "" : " (centavos ajustados)"}`;
  const juros = p.juros > 0 ? ` · juros de <b>${fmt(p.juros)}</b>` : "";
  caixa.innerHTML = `<div class="pc-tot">${cabeca} = total <b>${fmt(p.total)}</b>${juros}</div>
    De ${dBRy(p.lista[0].data)} a ${dBRy(p.lista[p.lista.length - 1].data)}.
    <ol>${p.lista.map(x => `<li>${x.parcela === "entrada" ? "Entrada" : "Parcela " + esc(x.parcela)}: ${dBRy(x.data)} · ${fmt(x.valor)}</li>`).join("")}</ol>`;
}
["#lnRep", "#lnPcN", "#lnPcModo", "#lnPcEntrada", "#lnPcJuros", "#lnPcInt", "#lnPcPrimeira", "#lnValor", "#lnData"]
  .forEach(s => $(s).addEventListener("input", atualizarParcelas));
$("#lnRep").addEventListener("change", () => { atualizarParcelas(); atualizarDica(); });

$("#segTipo").addEventListener("click", e => {
  const b = e.target.closest("button");
  if (b) { mTipo = b.dataset.t; atualizarForm(); }
});
$("#segStatus").addEventListener("click", e => {
  const b = e.target.closest("button");
  if (b) { mStatus = b.dataset.s; atualizarForm(); }
});
/* O select escondido guarda a chave; a pessoa vê e escreve no campo de texto. */
function usarTextoClass() {
  const campo = $("#lnClassTxt"), k = chavePorNome(mTipo, campo.value);
  if (!k) return;
  const sel = $("#lnClass");
  if (![...sel.options].some(o => o.value === k)) sel.add(new Option(opcoesDe(mTipo)[k], k));
  sel.value = k;
  atualizarDica();
}
$("#lnClassTxt").addEventListener("change", usarTextoClass);
$("#lnCancelar").onclick = () => fecharModal("#mdLanc");
$("#fmLanc").addEventListener("submit", salvarLanc);
$("#btnNovo").onclick = () => { if (cfg) abrirLanc(null); else toast("Carregando…"); };
$("#lnExcluir").onclick = () => {
  if (!edit) return;
  const l = edit, proximos = proximosDaSerie(l);
  const extra = proximos.length && { texto: `Este e os próximos ${proximos.length}`, cb: () => {
    [l, ...proximos].forEach(x => removeItem(x.id));
    fecharModal("#mdLanc");
    render();
    toast(`${proximos.length + 1} lançamentos excluídos`);
  } };
  confirmar("Excluir lançamento?", `"${l.desc || rotulo(l)}" de ${fmt(l.valor)} será apagado.`, () => {
    removeItem(l.id);
    fecharModal("#mdLanc");
    render();
    toast("Lançamento excluído");
  }, extra);
};

/* ---------- baixa parcial ---------- */
let parteDe = null;
$("#lnParte").onclick = () => {
  parteDe = edit;
  if (!parteDe) return;
  fecharModal("#mdLanc");
  $("#ptTitulo").textContent = ehEntrada(parteDe) ? "Recebi uma parte" : "Paguei uma parte";
  $("#ptTexto").textContent = `${parteDe.desc || rotulo(parteDe)}: ${fmt(parteDe.valor)} em aberto. O que faltar continua previsto.`;
  $("#ptValor").value = "";
  abrirModal("#mdParte", "#ptValor");
};
$("#ptCancelar").onclick = () => fecharModal("#mdParte");
$("#fmParte").addEventListener("submit", e => {
  e.preventDefault();
  const l = parteDe && findItem(parteDe.id), v = arred(parseBR($("#ptValor").value));
  if (!l || l.status !== "previsto") { fecharModal("#mdParte"); return; }
  if (!(v > 0) || v >= l.valor) { toast(`Digite um valor maior que zero e menor que ${fmt(l.valor)}`); return; }
  const { feito, resto } = dividirBaixa(l, v, HOJE, uid());
  saveItem(resto);
  saveItem(feito);
  fecharModal("#mdParte");
  render();
  toast(`Registrado. Ainda faltam ${fmt(resto.valor)}`);
});

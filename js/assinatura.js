/* Assinatura no app: selo do teste grátis, janela de planos, modo só leitura e painel admin.
   Só vale com login (servidor próprio ou Supabase). Sem a tabela assinaturas no banco, nada aqui trava o app. */
let assinatura, ehAdmin = false, somenteLeitura = false, adminLinhas = null, papelConta = "admin";

const dataCurta = iso => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "—");

async function carregarAssinatura() {
  if (servidorLigado) {
    try {
      const eu = await api("GET", "/api/eu");
      contaServidor = eu;
      assinatura = eu.assinatura;
      ehAdmin = eu.usuario.dono_sistema === true;
      papelConta = eu.usuario.papel;
    } catch (e) { assinatura = undefined; return; }
    mostrarAssinatura();
    return;
  }
  if (!sb || !usuario) return;
  try {
    const [a, adm] = await Promise.all([
      sb.from("assinaturas").select("*").eq("user_id", usuario.id).maybeSingle(),
      sb.rpc("eh_admin"),
    ]);
    if (a.error) throw a.error;
    assinatura = a.data;
    ehAdmin = adm.data === true;
  } catch (e) {
    assinatura = undefined; // sistema de assinatura ainda não instalado no banco
    return;
  }
  mostrarAssinatura();
}

function mostrarAssinatura() {
  if (assinatura === undefined) return;
  const s = situacaoAssinatura(assinatura);
  somenteLeitura = !ehAdmin && (s.estado === "vencida" || papelConta === "somente_leitura");
  document.body.classList.toggle("so-leitura", somenteLeitura);

  // selo na barra lateral
  const selo = $("#assinSelo");
  const plural = n => `${n} ${n === 1 ? "dia" : "dias"}`;
  let txt = "";
  if (ehAdmin) txt = "";
  else if (s.estado === "teste") txt = `Teste grátis: ${plural(s.dias)}`;
  else if (s.estado === "vencida") txt = "Assinatura vencida · Assinar";
  else if (s.cancelada && s.dias <= 10) txt = `Assinatura acaba em ${plural(s.dias)}`;
  selo.hidden = !txt;
  selo.textContent = txt;
  selo.classList.toggle("bad", s.estado === "vencida");

  $("#leituraBar").hidden = !somenteLeitura;
  const soPapel = papelConta === "somente_leitura" && s.estado !== "vencida";
  $("#leituraTxt").innerHTML = soPapel ? "<b>Acesso só de leitura.</b> Você pode ver tudo, mas quem lança é o administrador da empresa."
    : "<b>Seu acesso venceu.</b> Seus dados continuam guardados e você pode ver tudo. Para lançar de novo, assine.";
  $("#leituraAssinar").hidden = soPapel;

  // cartão em Configurações
  $("#cfAssin").hidden = false;
  const plano = NOME_PLANO[assinatura && assinatura.plano] || "—";
  $("#cfAssinTxt").innerHTML = ehAdmin ? "Você é <b>administrador</b>: acesso liberado sempre."
    : s.estado === "teste" ? `Você está no <b>teste grátis</b>. Faltam <b>${plural(s.dias)}</b> (até ${dataCurta(s.ate)}).`
    : s.estado === "ativa" ? `Plano <b>${esc(plano)}</b> ${s.cancelada ? "cancelado: o acesso vale" : "ativo, renova"} até <b>${dataCurta(s.ate)}</b>.`
    : `Sua assinatura venceu em ${dataCurta(s.ate)}. Seus dados continuam guardados; assine para voltar a lançar.`;
  // o botão fica sempre: quem assina confere o plano, quem testa vê os preços, o admin vê a tela dos clientes
  $("#cfAssinBtn").textContent = !ehAdmin && s.estado !== "ativa" ? "Assinar" : "Ver planos";

  $("#t-admin").hidden = !ehAdmin;
  if (ehAdmin && adminLinhas === null) carregarAdmin();
}

/* ---------- planos e pagamento ---------- */
function abrirPlanos() {
  const s = situacaoAssinatura(assinatura);
  const plano = assinatura && NOME_PLANO[assinatura.plano];
  $("#plTexto").textContent = ehAdmin ? "Prévia: é assim que seus clientes veem os planos. Você é administrador e não precisa assinar."
    : s.estado === "vencida" ? "Seu acesso venceu. Seus dados estão guardados: assine e continue de onde parou."
    : s.estado === "ativa" && !s.cancelada ? `Seu plano agora: ${plano || "ativo"}, renova em ${dataCurta(s.ate)}. Para trocar ou cancelar, use o Mercado Pago.`
    : s.estado === "teste" ? `Você está no teste grátis até ${dataCurta(s.ate)}. Assine quando quiser: nada muda nos seus dados.`
    : "Escolha como quer pagar. Cancele quando quiser, direto no Mercado Pago.";
  const assinando = !ehAdmin && s.estado === "ativa" && !s.cancelada && assinatura;
  $$("[data-plano]").forEach(b => {
    const atual = assinando && assinatura.plano === b.dataset.plano;
    b.textContent = atual ? "Seu plano atual" : `Assinar ${b.dataset.plano}`;
    b.disabled = Boolean(atual);
  });
  abrirModal("#mdPlanos");
}

async function assinar(plano, botao) {
  if (ehAdmin) { toast("Prévia do administrador: aqui o cliente iria para o pagamento no Mercado Pago."); return; }
  if (!sb && !servidorLigado) return;
  const antes = botao.textContent;
  botao.disabled = true;
  botao.textContent = "Abrindo o Mercado Pago…";
  try {
    if (servidorLigado) { location.href = (await api("POST", "/api/assinatura/pagar", { plano })).url; return; }
    const { data, error } = await sb.functions.invoke("assinatura", { body: { plano } });
    if (error) {
      let msg = "";
      try { msg = (await error.context.json()).erro; } catch (e) { /* sem corpo */ }
      throw new Error(msg || "O pagamento não respondeu. Tente de novo em instantes.");
    }
    if (!data || !data.url) throw new Error((data && data.erro) || "O Mercado Pago não devolveu o link de pagamento.");
    location.href = data.url;
  } catch (e) {
    toast(e.message);
    botao.disabled = false;
    botao.textContent = antes;
  }
}

$$("[data-plano]").forEach(b => { b.onclick = () => assinar(b.dataset.plano, b); });
$("#plFechar").onclick = () => fecharModal("#mdPlanos");
$("#assinSelo").onclick = abrirPlanos;
$("#cfAssinBtn").onclick = abrirPlanos;
$("#leituraAssinar").onclick = abrirPlanos;

/* Volta do Mercado Pago: a liberação chega pelo aviso, alguns segundos depois. */
function voltouDoPagamento() {
  if (!new URLSearchParams(buscaInicial).has("assinatura")) return;
  history.replaceState(null, "", location.pathname + location.hash);
  toast("Recebemos sua assinatura. A liberação chega em alguns instantes.");
  let vezes = 0;
  const conferir = setInterval(async () => {
    await carregarAssinatura();
    if (++vezes >= 12 || situacaoAssinatura(assinatura).estado === "ativa") clearInterval(conferir);
  }, 5000);
}

/* ---------- modo só leitura: vê tudo, mas não lança ---------- */
function bloquearLeitura(e) {
  e.preventDefault();
  e.stopImmediatePropagation();
  if (papelConta === "somente_leitura") { toast("Seu acesso é só de leitura. Peça ao administrador da empresa."); return; }
  $$(".modal-bg.on").forEach(m => { if (m.id !== "mdPlanos") fecharModal("#" + m.id); });
  abrirPlanos();
}
document.addEventListener("click", e => {
  if (somenteLeitura && e.target.closest("#btnNovo,[data-baixa],[data-edit],[data-delrule],#btnMetas")) bloquearLeitura(e);
}, true);
document.addEventListener("submit", e => {
  if (somenteLeitura && e.target.id !== "fmLogin" && e.target.id !== "fmLiberar") bloquearLeitura(e);
}, true);

/* ---------- painel admin ---------- */
async function carregarAdmin() {
  if (!ehAdmin) return;
  $("#admStatus").textContent = "Carregando…";
  let data, error;
  if (servidorLigado) {
    try { data = (await api("GET", "/api/admin/empresas")).empresas.map(e => ({ ...e, user_id: e.id })); }
    catch (e) { error = e; }
  } else ({ data, error } = await sb.rpc("painel_admin"));
  if (error) { $("#admStatus").textContent = "Não consegui carregar: " + error.message; return; }
  adminLinhas = data || [];
  $("#admStatus").textContent = "Atualizado às " + new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  renderAdmin();
}

function chipSituacao(l) {
  const s = situacaoAssinatura(l);
  if (s.estado === "teste") return `<span class="chip warn">Teste · ${s.dias}d</span>`;
  if (s.estado === "vencida") return `<span class="chip out">Vencida</span>`;
  if (s.cancelada) return `<span class="chip mut">Cancelada · ${s.dias}d</span>`;
  return `<span class="chip in">${l.plano === "cortesia" ? "Cortesia" : "Ativa"}</span>`;
}

function renderAdmin() {
  if (!ehAdmin || !adminLinhas) return;
  const r = resumoAdmin(adminLinhas);
  $("#admTiles").innerHTML =
    tile("Empresas cadastradas", String(r.total), `${r.novas30} nos últimos 30 dias`) +
    tile("Assinantes ativos", String(r.ativas), r.cortesia ? `${r.cortesia} de cortesia` : "pagando em dia", "pos") +
    tile("Em teste grátis", String(r.teste), "podem virar assinantes") +
    tile("Receita por mês", fmt(r.receita), `vencidas: ${r.vencidas} · usaram na semana: ${r.usaram7}`);
  const busca = norm($("#admBusca").value || "");
  const linhas = adminLinhas.filter(l => !busca || norm(`${l.empresa || ""} ${l.email || ""}`).includes(busca));
  $("#admCorpo").innerHTML = linhas.map(l => `<tr>
      <td><b>${esc(l.empresa || "Sem nome")}</b><div class="small muted">${esc(l.email || "")}</div></td>
      <td>${chipSituacao(l)}</td>
      <td>${esc(NOME_PLANO[l.plano] || l.plano)}</td>
      <td>${dataCurta(l.criado)}</td>
      <td>${dataCurta(situacaoAssinatura(l).ate)}</td>
      <td>${l.ultimo_uso ? dataCurta(l.ultimo_uso) : "nunca"}</td>
      <td class="r num">${l.lancamentos || 0}</td>
      <td class="r"><button class="btn sm" data-liberar="${esc(l.user_id)}">Liberar dias</button></td>
    </tr>`).join("") || `<tr><td colspan="8">${vazio(busca ? "Nenhuma empresa com esse nome." : "Nenhuma empresa cadastrada ainda.")}</td></tr>`;
}

let liberarPara = null;
document.addEventListener("click", e => {
  const b = e.target.closest("[data-liberar]");
  if (!b || !adminLinhas) return;
  const l = adminLinhas.find(x => x.user_id === b.dataset.liberar);
  if (!l) return;
  liberarPara = l.user_id;
  $("#lbTexto").textContent = `${l.empresa || "Sem nome"} (${l.email || ""}) ganha dias de acesso sem pagar. Se já estiver em dia, os dias somam no fim.`;
  abrirModal("#mdLiberar", "#lbDias");
});
$("#lbCancelar").onclick = () => fecharModal("#mdLiberar");
$("#fmLiberar").addEventListener("submit", async e => {
  e.preventDefault();
  const dias = Math.round(Number($("#lbDias").value));
  if (!(dias >= 1 && dias <= 3660)) { toast("Escolha de 1 a 3660 dias."); return; }
  let error;
  if (servidorLigado) await api("POST", `/api/admin/empresas/${liberarPara}/liberar`, { dias }).catch(e => { error = e; });
  else ({ error } = await sb.rpc("admin_liberar", { alvo: liberarPara, dias }));
  if (error) { toast("Não deu certo: " + error.message); return; }
  fecharModal("#mdLiberar");
  toast(`Liberados ${dias} dias.`);
  carregarAdmin();
});
$("#admBusca").addEventListener("input", renderAdmin);
$("#admAtualizar").onclick = carregarAdmin;
$("#admPlanos").onclick = abrirPlanos;

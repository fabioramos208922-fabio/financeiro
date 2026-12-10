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

const plural = n => `${n} ${n === 1 ? "dia" : "dias"}`;
const precoPlano = p => (PLANOS_ANKORIX[p] ? `${fmt(PLANOS_ANKORIX[p].valor)}${p === "anual" ? "/ano" : "/mês"}` : "");
let planosAbertosSozinho = false;

/* Dias liberados pelo admin (cortesia): usa tudo, sem tela de planos. */
const ehCortesia = (a, s) => Boolean(a) && a.plano === "cortesia" && s.estado === "ativa";

function mostrarAssinatura() {
  if (assinatura === undefined) return;
  const s = situacaoAssinatura(assinatura);
  const semPlano = !ehAdmin && s.estado === "sem_plano";
  const cortesia = !ehAdmin && ehCortesia(assinatura, s);
  const estavaTravado = somenteLeitura;
  somenteLeitura = !ehAdmin && (s.estado === "vencida" || semPlano || papelConta === "somente_leitura");
  document.body.classList.toggle("so-leitura", somenteLeitura);

  // o admin liberou dias enquanto a pessoa estava com o app aberto: fecha os planos e avisa
  if (estavaTravado && !somenteLeitura) {
    if ($("#mdPlanos").classList.contains("on")) fecharModal("#mdPlanos");
    toast(cortesia ? `Seu acesso foi liberado até ${dataCurta(s.ate)}. Pode usar tudo!` : "Seu acesso foi liberado. Pode usar tudo!");
  }

  // selo no topo
  const selo = $("#assinSelo");
  let txt = "";
  if (ehAdmin) txt = "";
  else if (semPlano) txt = "Escolher plano · 7 dias grátis";
  else if (s.estado === "teste") txt = s.cancelada ? `Teste acaba em ${plural(s.dias)}` : `Teste grátis: ${plural(s.dias)}`;
  else if (s.estado === "vencida") txt = "Assinatura vencida · Assinar";
  else if (cortesia) txt = s.dias <= 3 ? `Acesso liberado: ${plural(s.dias)}` : "";
  else if (s.cancelada && s.dias <= 10) txt = `Assinatura acaba em ${plural(s.dias)}`;
  selo.hidden = !txt;
  selo.textContent = txt;
  selo.classList.toggle("bad", s.estado === "vencida");

  // faixa de só leitura
  $("#leituraBar").hidden = !somenteLeitura;
  const soPapel = papelConta === "somente_leitura" && s.estado !== "vencida" && !semPlano;
  $("#leituraTxt").innerHTML = soPapel ? "<b>Acesso só de leitura.</b> Você pode ver tudo, mas quem lança é o administrador da empresa."
    : semPlano ? "<b>Falta só escolher o plano.</b> Os 7 primeiros dias são grátis e você pode cancelar antes de ser cobrado."
    : "<b>Seu acesso venceu.</b> Seus dados continuam guardados e você pode ver tudo. Para lançar de novo, assine.";
  $("#leituraAssinar").textContent = semPlano ? "Escolher plano" : "Ver planos";
  $("#leituraAssinar").hidden = soPapel;

  // cartão em Configurações
  $("#cfAssin").hidden = false;
  const plano = NOME_PLANO[assinatura && assinatura.plano] || "—";
  const valor = precoPlano(assinatura && assinatura.plano);
  $("#cfAssinTxt").innerHTML = ehAdmin ? "Você é <b>administrador</b>: acesso liberado sempre."
    : semPlano ? "Falta escolher o plano e cadastrar o cartão. Os <b>7 primeiros dias são grátis</b>."
    : cortesia ? `Seu acesso foi <b>liberado</b> até <b>${dataCurta(s.ate)}</b>. Pode usar tudo normalmente, sem escolher plano.`
    : s.estado === "teste" && s.cancelada ? `Assinatura <b>cancelada</b>: você usa até <b>${dataCurta(s.ate)}</b> e não será cobrado.`
    : s.estado === "teste" ? `<b>Teste grátis</b> até <b>${dataCurta(s.ate)}</b>. Depois, o plano <b>${esc(plano)}</b> (${valor}) é cobrado no cartão automaticamente. Cancele antes, se não quiser continuar.`
    : s.estado === "ativa" ? `Plano <b>${esc(plano)}</b> ${s.cancelada ? "cancelado: o acesso vale" : "ativo, renova"} até <b>${dataCurta(s.ate)}</b>.`
    : `Sua assinatura venceu em ${dataCurta(s.ate)}. Seus dados continuam guardados; assine para voltar a lançar.`;
  // o botão fica sempre: quem assina confere o plano, quem testa vê os preços, o admin vê a tela dos clientes
  $("#cfAssinBtn").textContent = semPlano ? "Escolher plano" : !ehAdmin && s.estado === "vencida" ? "Assinar" : "Ver planos";
  $("#cfCancelar").hidden = ehAdmin || s.cancelada || !(s.estado === "teste" || s.estado === "ativa") || !PLANOS_ANKORIX[assinatura && assinatura.plano];

  $("#t-admin").hidden = !ehAdmin;
  if (ehAdmin && adminLinhas === null) carregarAdmin();

  // conta nova: os planos abrem sozinhos, uma vez, logo depois de entrar
  if (semPlano && !planosAbertosSozinho && !$("#mdPlanos").classList.contains("on")) { planosAbertosSozinho = true; abrirPlanos(); }
}

/* ---------- planos e pagamento ---------- */
function abrirPlanos() {
  const s = situacaoAssinatura(assinatura);
  const plano = assinatura && assinatura.plano;
  const comTeste = !(assinatura && assinatura.teste_usado);
  const primeira = dataCurta(new Date(Date.now() + DIAS_TESTE * UM_DIA).toISOString());
  const assinando = !ehAdmin && (s.estado === "ativa" || s.estado === "teste") && !s.cancelada && PLANOS_ANKORIX[plano];
  const cortesia = !ehAdmin && ehCortesia(assinatura, s);
  $("#plTitulo").textContent = !ehAdmin && s.estado === "sem_plano" ? "Escolha seu plano" : "Planos do Alívio";
  $("#plTexto").textContent = ehAdmin ? "Prévia: é assim que seus clientes veem os planos. Você é administrador e não precisa assinar."
    : cortesia ? `Seu acesso está liberado até ${dataCurta(s.ate)} e você não precisa assinar agora. Se quiser, já pode escolher um plano para quando acabar.`
    : assinando && s.estado === "teste" ? `Você está nos 7 dias grátis até ${dataCurta(s.ate)}. Depois, o plano ${NOME_PLANO[plano]} é cobrado automaticamente no cartão.`
    : assinando ? `Seu plano agora: ${NOME_PLANO[plano]}, renova em ${dataCurta(s.ate)}.`
    : s.estado === "vencida" ? "Seu acesso venceu. Seus dados estão guardados: assine e continue de onde parou."
    : comTeste ? `Use 7 dias grátis. Você cadastra o cartão no Mercado Pago agora e a primeira cobrança só acontece em ${primeira}. Cancele antes e não paga nada.`
    : "Escolha como quer pagar. Cancele quando quiser.";
  $$("[data-plano]").forEach(b => {
    const p = b.dataset.plano;
    const atual = assinando && plano === p;
    b.textContent = atual ? "Seu plano atual" : assinando ? `Trocar para ${p}` : comTeste ? "Começar 7 dias grátis" : `Assinar ${p}`;
    b.disabled = Boolean(atual);
    // o plano escolhido no cadastro aparece em destaque
    b.closest(".plano").classList.toggle("escolhido", !assinando && plano === p);
  });
  $("#plGratis").hidden = !comTeste || Boolean(assinando) || ehAdmin || cortesia;
  $("#plFechar").textContent = !ehAdmin && s.estado === "sem_plano" ? "Depois" : "Fechar";
  abrirModal("#mdPlanos");
}

/* Chama a função "assinatura" (Supabase) ou o servidor próprio. */
async function pedirAssinatura(corpo) {
  if (servidorLigado) return api("POST", corpo.acao === "cancelar" ? "/api/assinatura/cancelar" : "/api/assinatura/pagar", corpo);
  const { data, error } = await sb.functions.invoke("assinatura", { body: corpo });
  if (error) {
    let msg = "";
    try { msg = (await error.context.json()).erro; } catch (e) { /* sem corpo */ }
    throw new Error(msg || "O pagamento não respondeu. Tente de novo em instantes.");
  }
  if (data && data.erro) throw new Error(data.erro);
  return data || {};
}

async function assinar(plano, botao) {
  if (ehAdmin) { toast("Prévia do administrador: aqui o cliente iria cadastrar o cartão no Mercado Pago."); return; }
  if (!sb && !servidorLigado) return;
  const antes = botao.textContent;
  botao.disabled = true;
  botao.textContent = "Abrindo o Mercado Pago…";
  try {
    const r = await pedirAssinatura({ plano });
    if (!r.url) throw new Error("O Mercado Pago não devolveu o link de pagamento.");
    location.href = r.url;
  } catch (e) {
    toast(e.message);
    botao.disabled = false;
    botao.textContent = antes;
  }
}

function cancelarAssinatura() {
  const s = situacaoAssinatura(assinatura);
  const texto = s.estado === "teste"
    ? `Você ainda está no teste grátis: cancelando agora, nada será cobrado. Pode usar até ${dataCurta(s.ate)}.`
    : `As próximas cobranças param. Você continua usando até ${dataCurta(s.ate)}, que já está pago.`;
  confirmar("Cancelar a assinatura?", texto, async () => {
    try {
      await pedirAssinatura({ acao: "cancelar" });
      toast("Assinatura cancelada. Nada mais será cobrado.");
    } catch (e) { toast(e.message); }
    await carregarAssinatura();
  });
}

$$("[data-plano]").forEach(b => { b.onclick = () => assinar(b.dataset.plano, b); });
$("#plFechar").onclick = () => fecharModal("#mdPlanos");
$("#assinSelo").onclick = abrirPlanos;
$("#cfAssinBtn").onclick = abrirPlanos;
$("#cfCancelar").onclick = cancelarAssinatura;
$("#leituraAssinar").onclick = abrirPlanos;

/* Volta do Mercado Pago: a liberação chega pelo aviso, alguns segundos depois. */
function voltouDoPagamento() {
  if (!new URLSearchParams(buscaInicial).has("assinatura")) return;
  history.replaceState(null, "", location.pathname + location.hash);
  planosAbertosSozinho = true;
  toast("Cartão recebido. A liberação chega em alguns instantes.");
  let vezes = 0;
  const conferir = setInterval(async () => {
    await carregarAssinatura();
    const e = situacaoAssinatura(assinatura).estado;
    if (++vezes >= 12 || e === "ativa" || e === "teste") {
      clearInterval(conferir);
      if (e === "teste") toast("Pronto! Seus 7 dias grátis começaram.");
    }
  }, 5000);
}

/* ---------- modo só leitura: vê tudo, mas não lança ---------- */
let ultimaConferida = 0;
/* Busca a assinatura de novo (no máximo a cada 15 s): pega os dias que o admin liberou sem precisar recarregar. */
async function reconferirAssinatura(forcar) {
  if (!forcar && Date.now() - ultimaConferida < 15000) return;
  ultimaConferida = Date.now();
  await carregarAssinatura();
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && somenteLeitura) reconferirAssinatura(); });
window.addEventListener("focus", () => { if (somenteLeitura) reconferirAssinatura(); });
setInterval(() => { if (somenteLeitura && !document.hidden) reconferirAssinatura(); }, 60000);

async function bloquearLeitura(e) {
  e.preventDefault();
  e.stopImmediatePropagation();
  // antes de mostrar os planos, confere se o admin não liberou dias nesse meio tempo
  await reconferirAssinatura(true);
  if (!somenteLeitura) return; // liberado: o aviso já apareceu, é só tentar de novo
  if (papelConta === "somente_leitura" && situacaoAssinatura(assinatura).estado !== "sem_plano") { toast("Seu acesso é só de leitura. Peça ao administrador da empresa."); return; }
  $$(".modal-bg.on").forEach(m => { if (m.id !== "mdPlanos") fecharModal("#" + m.id); });
  abrirPlanos();
}
document.addEventListener("click", e => {
  if (somenteLeitura && e.target.closest("#btnNovo,[data-baixa],[data-edit],[data-delrule],#btnMetas")) bloquearLeitura(e);
}, true);
document.addEventListener("submit", e => {
  if (somenteLeitura && !["fmLogin", "fmLiberar", "fmSenha"].includes(e.target.id)) bloquearLeitura(e);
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
  await carregarExtrasAdmin();
  $("#admStatus").textContent = "Atualizado às " + new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  renderAdmin();
}

function chipSituacao(l) {
  const s = situacaoAssinatura(l);
  if (s.estado === "sem_plano") return `<span class="chip mut">Sem cartão</span>`;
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
    tile("Em teste grátis", String(r.teste), r.semPlano ? `${r.semPlano} sem cartão ainda` : "com cartão cadastrado") +
    tile("Receita por mês", fmt(r.receita), `vencidas: ${r.vencidas} · usaram na semana: ${r.usaram7}`);
  const busca = norm($("#admBusca").value || "");
  const linhas = adminLinhas.filter(l => passaFiltroAdmin(l) && (!busca || norm(`${l.empresa || ""} ${l.email || ""}`).includes(busca)));
  $("#admCorpo").innerHTML = linhas.map(l => `<tr>
      <td><b>${esc(l.empresa || "Sem nome")}</b><div class="small muted">${esc(l.email || "")}</div></td>
      <td>${chipSituacao(l)}${chipsExtras(l)}</td>
      <td>${esc(NOME_PLANO[l.plano] || l.plano)}</td>
      <td>${dataCurta(l.criado)}</td>
      <td>${dataCurta(situacaoAssinatura(l).ate)}</td>
      <td>${l.ultimo_uso ? dataCurta(l.ultimo_uso) : "nunca"}</td>
      <td class="r num">${l.lancamentos || 0}</td>
      <td class="r">${extraDe(l) ? `<button class="btn sm" data-gerenciar="${esc(l.user_id)}">Gerenciar</button>` : `<button class="btn sm" data-liberar="${esc(l.user_id)}">Liberar dias</button>`}</td>
    </tr>`).join("") || `<tr><td colspan="8">${vazio(busca || adminFiltro ? "Nenhuma empresa encontrada." : "Nenhuma empresa cadastrada ainda.")}</td></tr>`;
}

let liberarPara = null;
document.addEventListener("click", e => {
  const b = e.target.closest("[data-liberar]");
  if (b) abrirLiberar(b.dataset.liberar);
});
function abrirLiberar(id) {
  const l = (adminLinhas || []).find(x => x.user_id === id);
  if (!l) return;
  liberarPara = l.user_id;
  $("#lbTexto").textContent = `${l.empresa || "Sem nome"} (${l.email || ""}) ganha dias de acesso sem pagar. Se já estiver em dia, os dias somam no fim.`;
  abrirModal("#mdLiberar", "#lbDias");
}
$("#lbCancelar").onclick = () => fecharModal("#mdLiberar");
$("#fmLiberar").addEventListener("submit", async e => {
  e.preventDefault();
  const dias = Math.round(Number($("#lbDias").value));
  if (!(dias >= 1 && dias <= 3660)) { toast("Escolha de 1 a 3660 dias."); return; }
  let error;
  if (servidorLigado) await api("POST", `/api/admin/empresas/${liberarPara}/liberar`, { dias }).catch(e => { error = e; });
  else ({ error } = await sb.rpc(adminExtras ? "admin_liberar_dias" : "admin_liberar", { alvo: liberarPara, dias }));
  if (error) { toast("Não deu certo: " + error.message); return; }
  fecharModal("#mdLiberar");
  toast(`Liberados ${dias} dias.`);
  carregarAdmin();
});
$("#admBusca").addEventListener("input", renderAdmin);
$("#admAtualizar").onclick = carregarAdmin;
$("#admPlanos").onclick = abrirPlanos;

/* Painel Admin: visão geral, empresas, suporte, avisos, equipe e histórico.
   Os dados vêm de supabase/assinatura.sql, admin.sql e suporte.sql. Sem algum deles, ou no servidor
   próprio, a seção que depende dele não aparece. A conversa do suporte fica em js/telas/suporte.js. */
let adminExtras = null, adminChamados = null, adminSecao = "geral", contaAberta = null, liberarPara = null;

const DIAS_SEM_USO = 14;
const FILTROS_ADMIN = {
  "": { nome: "Todas", vale: () => true },
  ativas: { nome: "Com acesso", vale: l => ["ativa", "teste"].includes(situacaoAssinatura(l).estado) },
  vencendo: { nome: "Vencem em 7 dias", vale: l => venceLogo(l) },
  vencidas: { nome: "Vencidas", vale: l => situacaoAssinatura(l).estado === "vencida" },
  cartao: { nome: "Sem cartão", vale: l => situacaoAssinatura(l).estado === "sem_plano" },
  paradas: { nome: "Sem usar há " + DIAS_SEM_USO + " dias", vale: l => contaParada(l, DIAS_SEM_USO) },
  email: { nome: "E-mail pendente", vale: (l, x) => !!x && !x.email_confirmado, extra: true },
  bloqueadas: { nome: "Bloqueadas", vale: (l, x) => !!x && x.bloqueada, extra: true },
};
const ORDENS_ADMIN = {
  novas: (a, b) => String(b.criado).localeCompare(String(a.criado)),
  vence: (a, b) => (Date.parse(situacaoAssinatura(a).ate) || Infinity) - (Date.parse(situacaoAssinatura(b).ate) || Infinity),
  uso: (a, b) => (Date.parse(b.ultimo_uso) || 0) - (Date.parse(a.ultimo_uso) || 0),
  nome: (a, b) => (a.empresa || a.email || "").localeCompare(b.empresa || b.email || "", "pt-BR"),
};
const extraDe = l => (adminExtras && adminExtras.get(l.user_id)) || null;
const linhaAdmin = id => (adminLinhas || []).find(l => l.user_id === id);
const nomeEmpresa = l => l.empresa || "Sem nome";
const quandoCurto = iso => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");

/* ---------- carga ---------- */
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
  await Promise.all([carregarExtrasAdmin(), carregarChamadosAdmin(), carregarEquipe(), carregarRanking()]);
  $("#admStatus").textContent = "Atualizado às " + new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  renderAdmin();
}

async function carregarExtrasAdmin() {
  let mapa = null;
  if (!servidorLigado && sb) {
    const { data, error } = await sb.rpc("admin_contas");
    if (!error) mapa = new Map((data || []).map(x => [x.user_id, x]));
  }
  adminExtras = mapa;
  if (!mapa) return;
  carregarHistorico();
  mostrarAvisoNoAdmin();
}

/* Chama uma ação do banco; devolve true se deu certo. */
async function acaoAdmin(nome, dados, sucesso) {
  let error;
  try { ({ error } = await sb.rpc(nome, dados)); } catch (e) { error = e; }
  if (error) { toast("Não deu certo: " + error.message); return false; }
  toast(sucesso);
  await carregarAdmin();
  if (contaAberta && $("#mdConta").classList.contains("on")) desenharConta();
  return true;
}

/* ---------- seções ---------- */
const SECOES_ADMIN = { geral: () => true, empresas: () => true, ranking: () => !!rankingAdmin, suporte: () => !!adminChamados, avisos: () => !!adminExtras, equipe: () => equipeOk, historico: () => !!adminExtras };
function abrirSecao(s) {
  adminSecao = SECOES_ADMIN[s] && SECOES_ADMIN[s]() ? s : "geral";
  $$("#admNav button").forEach(b => {
    b.hidden = !SECOES_ADMIN[b.dataset.secao]();
    b.setAttribute("aria-pressed", b.dataset.secao === adminSecao);
  });
  $$("#p-admin [data-parte]").forEach(p => { p.hidden = p.dataset.parte !== adminSecao; });
}

function renderAdmin() {
  if (!ehAdmin || !adminLinhas) return;
  renderGeral();
  renderEmpresas();
  abrirSecao(adminSecao);
  const n = (adminChamados || []).filter(c => c.status === "aberto").length;
  for (const s of ["#admConta", "#admBola"]) { $(s).hidden = !n; $(s).textContent = n; }
}

/* ---------- visão geral ---------- */
function renderGeral() {
  const r = resumoAdmin(adminLinhas), abertos = (adminChamados || []).filter(c => c.status === "aberto");
  $("#admTiles").innerHTML =
    tile("Empresas cadastradas", String(r.total), `${r.novas30} nos últimos 30 dias`) +
    tile("Com acesso liberado", String(r.ativas + r.teste), `${r.ativas - r.cortesia} pagando · ${r.cortesia} cortesia · ${r.teste} em teste`, "pos") +
    tile("Receita por mês", fmt(r.receita), "só de quem paga plano") +
    tile("Usaram nesta semana", String(r.usaram7), r.total ? `${Math.round(r.usaram7 / r.total * 100)}% das empresas` : "");

  // o que pede uma ação sua, do mais urgente para o menos
  const conta = f => adminLinhas.filter(l => FILTROS_ADMIN[f].vale(l, extraDe(l))).length;
  const itens = [
    [abertos.length, "conversa de suporte esperando resposta", "conversas de suporte esperando resposta", 'data-secao="suporte"', "out"],
    [conta("email"), "conta não confirmou o e-mail", "contas não confirmaram o e-mail", 'data-filtrar="email"', "warn"],
    [conta("vencendo"), "acesso vence em até 7 dias", "acessos vencem em até 7 dias", 'data-filtrar="vencendo"', "warn"],
    [conta("vencidas"), "empresa está com o acesso vencido", "empresas estão com o acesso vencido", 'data-filtrar="vencidas"', "out"],
    [conta("cartao"), "empresa criou a conta e não cadastrou o cartão", "empresas criaram a conta e não cadastraram o cartão", 'data-filtrar="cartao"', "mut"],
    [conta("paradas"), `empresa com acesso não usa há ${DIAS_SEM_USO} dias`, `empresas com acesso não usam há ${DIAS_SEM_USO} dias`, 'data-filtrar="paradas"', "mut"],
  ].filter(i => i[0]);
  $("#admAtencao").innerHTML = itens.map(([n, um, varios, alvo, cor]) => `<button type="button" class="adm-item" ${alvo}><span class="chip ${cor}">${n}</span><span>${n === 1 ? um : varios}</span><span class="adm-seta" aria-hidden="true">›</span></button>`).join("")
    || vazio("Tudo em dia. Nada precisa de você agora.");

  const meses = cadastrosPorMes(adminLinhas, HOJE), topo = Math.max(1, ...meses.map(m => m.n));
  $("#admMeses").innerHTML = meses.map(m => `<div class="adm-mes"><b class="num">${m.n}</b><i style="height:${Math.round(m.n / topo * 100)}%"></i><span>${MESES[Number(m.mk.slice(5)) - 1]}</span></div>`).join("");
  $("#admNovas").innerHTML = [...adminLinhas].sort(ORDENS_ADMIN.novas).slice(0, 5).map(l => `<button type="button" class="adm-item" data-gerenciar="${esc(l.user_id)}">
      <span class="adm-quem"><b>${esc(nomeEmpresa(l))}</b><span class="small muted">${esc(l.email || "")}</span></span>${chipSituacao(l)}<span class="small muted">${dataCurta(l.criado)}</span></button>`).join("")
    || vazio("Nenhuma empresa cadastrada ainda.");
}

/* ---------- empresas ---------- */
function chipSituacao(l) {
  const s = situacaoAssinatura(l);
  if (s.estado === "sem_plano") return `<span class="chip mut">Sem cartão</span>`;
  if (s.estado === "teste") return `<span class="chip warn">Teste · ${s.dias}d</span>`;
  if (s.estado === "vencida") return `<span class="chip out">Vencida</span>`;
  if (s.cancelada) return `<span class="chip mut">Cancelada · ${s.dias}d</span>`;
  return `<span class="chip in">${l.plano === "cortesia" ? "Cortesia" : "Ativa"}</span>`;
}
function chipsExtras(l) {
  const x = extraDe(l);
  if (!x) return "";
  return (x.bloqueada ? ' <span class="chip out">Bloqueada</span>' : "") + (x.email_confirmado ? "" : ' <span class="chip warn">E-mail pendente</span>')
    + (x.administrador ? ' <span class="chip acc">Admin</span>' : "");
}

function empresasFiltradas() {
  const busca = norm($("#admBusca").value || ""), f = FILTROS_ADMIN[$("#admFiltro").value] || FILTROS_ADMIN[""];
  return adminLinhas.filter(l => f.vale(l, extraDe(l)) && (!busca || norm(`${l.empresa || ""} ${l.email || ""}`).includes(busca)))
    .sort(ORDENS_ADMIN[$("#admOrdem").value] || ORDENS_ADMIN.novas);
}

function renderEmpresas() {
  if (!adminLinhas) return;
  const sel = $("#admFiltro"), atual = sel.value;
  sel.innerHTML = Object.entries(FILTROS_ADMIN).filter(([, f]) => !f.extra || adminExtras)
    .map(([k, f]) => `<option value="${k}">${f.nome} (${adminLinhas.filter(l => f.vale(l, extraDe(l))).length})</option>`).join("");
  sel.value = atual;
  if (sel.selectedIndex < 0) sel.value = "";
  const linhas = empresasFiltradas();
  $("#admCorpo").innerHTML = linhas.map(l => `<tr>
      <td><b>${esc(nomeEmpresa(l))}</b><div class="small muted">${esc(l.email || "")}</div></td>
      <td><span class="adm-chips">${chipSituacao(l)}${chipsExtras(l)}</span></td>
      <td>${esc(NOME_PLANO[l.plano] || l.plano)}<div class="small muted">${situacaoAssinatura(l).ate ? "até " + dataCurta(situacaoAssinatura(l).ate) : "sem data"}</div></td>
      <td>${l.ultimo_uso ? dataCurta(l.ultimo_uso) : "nunca"}<div class="small muted">${l.lancamentos || 0} ${l.lancamentos === 1 ? "lançamento" : "lançamentos"}</div></td>
      <td>${dataCurta(l.criado)}</td>
      <td class="r">${extraDe(l) ? `<button class="btn sm" data-gerenciar="${esc(l.user_id)}">Abrir</button>` : `<button class="btn sm" data-liberar="${esc(l.user_id)}">Liberar dias</button>`}</td>
    </tr>`).join("") || `<tr><td colspan="6">${vazio("Nenhuma empresa encontrada.")}</td></tr>`;
  $("#admQtd").textContent = `${linhas.length} de ${adminLinhas.length}`;
}

/* Planilha do que está na tela (com o filtro e a busca). */
function baixarEmpresas() {
  // texto que começa com = + - @ viraria fórmula na planilha
  const campo = v => { const t = String(v ?? ""); return '"' + (/^[=+\-@\t\r]/.test(t) ? "'" + t : t).replace(/"/g, '""') + '"'; };
  const linhas = empresasFiltradas().map(l => {
    const s = situacaoAssinatura(l), x = extraDe(l);
    return [nomeEmpresa(l), l.email, { sem_plano: "Sem cartão", teste: "Teste", vencida: "Vencida", ativa: "Ativa" }[s.estado], NOME_PLANO[l.plano] || l.plano,
      s.ate ? dataCurta(s.ate) : "", dataCurta(l.criado), l.ultimo_uso ? dataCurta(l.ultimo_uso) : "", l.lancamentos || 0, x ? (x.email_confirmado ? "Sim" : "Não") : "", x ? (x.bloqueada ? "Sim" : "Não") : ""];
  });
  const cab = ["Empresa", "E-mail", "Situação", "Plano", "Vence", "Cadastro", "Último uso", "Lançamentos", "E-mail confirmado", "Bloqueada"];
  baixarArquivo(`empresas-alivio-${HOJE}.csv`, "\ufeff" + [cab, ...linhas].map(l => l.map(campo).join(";")).join("\r\n"), "text/csv;charset=utf-8");
}

/* ---------- ficha da empresa ---------- */
function acaoConta(id, titulo, texto, botao, cls = "") {
  return `<div class="adm-acao"><span><b>${titulo}</b><span class="small muted">${texto}</span></span><button type="button" class="btn sm ${cls}" data-acao-conta="${id}">${botao}</button></div>`;
}

function desenharConta() {
  const l = linhaAdmin(contaAberta), x = l && extraDe(l);
  if (!x) { fecharModal("#mdConta"); return; }
  const s = situacaoAssinatura(l), dado = (n, v) => `<div><dt>${n}</dt><dd>${v}</dd></div>`;
  $("#ctaTitulo").textContent = nomeEmpresa(l);
  $("#ctaInfo").innerHTML = `<span>${esc(l.email || "")}</span><span class="adm-chips">${chipSituacao(l)}${chipsExtras(l)}</span>`;
  $("#ctaDados").innerHTML = dado("Plano", esc(NOME_PLANO[l.plano] || l.plano)) + dado("Acesso até", dataCurta(s.ate)) + dado("Cadastro", dataCurta(l.criado))
    + dado("Último login", x.ultimo_login ? quandoCurto(x.ultimo_login) : "nunca entrou") + dado("Último uso", l.ultimo_uso ? quandoCurto(l.ultimo_uso) : "nunca") + dado("Lançamentos", l.lancamentos || 0);

  let html = "";
  if (!x.email_confirmado) html += acaoConta("email", "Confirmar o e-mail", "Libera a entrada de quem não recebeu a mensagem.", "Confirmar", "pri");
  html += acaoConta("dias", "Liberar dias", "Soma dias de acesso sem pagar.", "Liberar");
  if (x.cobranca) html += `<p class="small muted adm-nota-cobranca">Essa conta é cobrada pelo Mercado Pago. Para mudar o vencimento, ela precisa cancelar a assinatura antes.</p>`;
  else {
    html += `<div class="adm-acao"><span><b>Mudar o vencimento</b><span class="small muted">O acesso vale até o fim desse dia.</span></span>
      <span class="adm-data"><input type="date" id="ctaData" aria-label="Novo vencimento" min="${HOJE}" value="${s.ate && s.estado === "ativa" ? isoDate(new Date(s.ate)) : addDays(HOJE, 30)}"><button type="button" class="btn sm" data-acao-conta="vencimento">Salvar</button></span></div>`;
    if (s.estado === "ativa" && !x.administrador) html += acaoConta("encerrar", "Encerrar o acesso agora", "A pessoa continua vendo os dados, mas não lança mais nada.", "Encerrar", "danger");
  }
  if (!x.administrador) {
    html += acaoConta("senha", "Criar senha provisória", "Para quem esqueceu a senha e não recebe e-mail.", "Criar senha");
    html += x.bloqueada ? acaoConta("desbloquear", "Desbloquear a conta", "A pessoa volta a conseguir entrar.", "Desbloquear", "pri")
      : acaoConta("bloquear", "Bloquear a conta", "A pessoa não consegue mais entrar. Nada é apagado.", "Bloquear", "danger");
  }
  $("#ctaAcoes").innerHTML = html;

  const meus = (adminChamados || []).filter(c => c.user_id === contaAberta);
  $("#ctaSuporteBox").hidden = !adminChamados;
  $("#ctaSuporte").innerHTML = meus.map(c => `<button type="button" class="adm-item" data-ver-chamado="${c.id}"><span class="adm-quem"><b>${esc(c.assunto)}</b><span class="small muted">${quandoCurto(c.atualizado)}</span></span>${chipChamado(c, true)}</button>`).join("")
    || '<p class="small muted" style="margin:0">Nenhuma conversa com esta empresa.</p>';
}

/* 12 letras e números sorteados, sem os que se confundem (l, o, 0, 1). */
function sortearSenha() {
  const letras = "abcdefghijkmnpqrstuvwxyz23456789", n = crypto.getRandomValues(new Uint8Array(12));
  return [...n].map(v => letras[v % 32]).join("").replace(/(.{4})(?=.)/g, "$1-");
}

const ACOES_CONTA = {
  email: l => confirmar("Confirmar o e-mail?", `Confirme só se você sabe que ${l.email} é mesmo da pessoa que criou a conta.`,
    () => acaoAdmin("admin_confirmar_email", { alvo: l.user_id }, "E-mail confirmado. A pessoa já pode entrar.")),
  dias: l => { fecharModal("#mdConta"); abrirLiberar(l.user_id); },
  vencimento: l => {
    const ate = $("#ctaData").value;
    if (!ate || ate < HOJE) { toast("Escolha uma data de hoje em diante."); return; }
    confirmar("Mudar o vencimento?", `O acesso de ${l.email} passa a valer até ${dBRy(ate)}.`,
      () => acaoAdmin("admin_vencimento", { alvo: l.user_id, ate }, "Vencimento mudado."));
  },
  encerrar: l => confirmar("Encerrar o acesso agora?", `${l.email} não vai mais conseguir lançar até assinar ou ganhar dias. Os dados continuam guardados.`,
    () => acaoAdmin("admin_vencimento", { alvo: l.user_id, ate: null }, "Acesso encerrado.")),
  senha: l => confirmar("Criar senha provisória?", `A senha atual de ${l.email} deixa de valer e os aparelhos conectados saem da conta. Faça isso só a pedido da própria pessoa.`,
    async () => {
      const senha = sortearSenha();
      if (!await acaoAdmin("admin_senha_provisoria", { alvo: l.user_id, senha }, "Senha provisória criada.")) return;
      if (contaAberta !== l.user_id || !$("#mdConta").classList.contains("on")) abrirConta(l.user_id);
      $("#ctaSenha").hidden = false;
      $("#ctaSenhaTxt").value = senha;
    }),
  bloquear: l => confirmar("Bloquear a conta?", `${l.email} sai de todos os aparelhos e não entra mais até você desbloquear.`,
    () => acaoAdmin("admin_bloquear", { alvo: l.user_id, bloquear: true }, "Conta bloqueada.")),
  desbloquear: l => acaoAdmin("admin_bloquear", { alvo: l.user_id, bloquear: false }, "Conta desbloqueada."),
};

async function abrirConta(id) {
  if (!extraDe({ user_id: id })) return;
  contaAberta = id;
  $("#ctaSenha").hidden = true;
  $("#ctaSenhaTxt").value = $("#ctaNota").value = "";
  $("#ctaNotaBox").hidden = $("#ctaNotaSalvar").disabled = true;
  $("#ctaMsg").hidden = true;
  $("#ctaMsg").reset();
  abrirModal("#mdConta", "#ctaFechar");
  desenharConta();
  if (!adminChamados) return;
  const { data, error } = await sb.rpc("admin_nota", { alvo: id });
  if (error || contaAberta !== id) return; // trocou de empresa enquanto carregava
  $("#ctaNota").value = data || "";
  $("#ctaNotaBox").hidden = $("#ctaNotaSalvar").disabled = false;
}

function abrirLiberar(id) {
  const l = linhaAdmin(id);
  if (!l) return;
  liberarPara = l.user_id;
  $("#lbTexto").textContent = `${nomeEmpresa(l)} (${l.email || ""}) ganha dias de acesso sem pagar. Se já estiver em dia, os dias somam no fim.`;
  abrirModal("#mdLiberar", "#lbDias");
}

document.addEventListener("click", e => {
  const b = e.target.closest("[data-gerenciar],[data-liberar],[data-acao-conta],[data-secao],[data-filtrar],[data-ver-chamado],[data-tirar-admin]");
  if (!b || !ehAdmin) return;
  const d = b.dataset;
  if (d.gerenciar) abrirConta(d.gerenciar);
  else if (d.liberar) abrirLiberar(d.liberar);
  else if (d.acaoConta) { const l = linhaAdmin(contaAberta); if (l) ACOES_CONTA[d.acaoConta](l); }
  else if (d.secao) abrirSecao(d.secao);
  else if (d.filtrar) { $("#admBusca").value = ""; $("#admFiltro").value = d.filtrar; renderEmpresas(); abrirSecao("empresas"); }
  else if (d.verChamado) { fecharModal("#mdConta"); abrirSecao("suporte"); abrirChamado(Number(d.verChamado)); }
  else if (d.tirarAdmin) confirmar("Tirar da equipe?", `${d.tirarAdmin} deixa de ver o painel Admin. A conta da pessoa continua existindo.`,
    () => acaoAdmin("admin_equipe_mudar", { quem: d.tirarAdmin, entrar: false }, "Acesso ao painel retirado."));
});
$("#ctaFechar").onclick = () => { $("#ctaSenhaTxt").value = ""; fecharModal("#mdConta"); };
$("#ctaCopiar").onclick = () => copiarCampo("#ctaSenhaTxt", "Senha copiada.");
$("#ctaNotaSalvar").onclick = async () => {
  const { error } = await sb.rpc("admin_nota_salvar", { alvo: contaAberta, texto: $("#ctaNota").value });
  toast(error ? "Não deu certo: " + error.message : "Anotação salva.");
};
$("#ctaEscrever").onclick = () => { $("#ctaMsg").hidden = !$("#ctaMsg").hidden; if (!$("#ctaMsg").hidden) $("#ctaAssunto").focus(); };
$("#ctaMsg").addEventListener("submit", async e => {
  e.preventDefault();
  const assunto = $("#ctaAssunto").value.trim(), texto = $("#ctaTexto").value.trim();
  if (!assunto || !texto) { toast("Escreva o assunto e a mensagem."); return; }
  const botao = e.target.querySelector("button");
  botao.disabled = true;
  if (await acaoAdmin("admin_suporte_abrir", { alvo: contaAberta, assunto, texto }, "Mensagem enviada. A empresa vê na aba Suporte.")) { e.target.reset(); e.target.hidden = true; }
  botao.disabled = false;
});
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
  toast(`Liberados ${plural(dias)}.`);
  carregarAdmin();
});
$("#admBusca").addEventListener("input", renderEmpresas);
$("#admFiltro").addEventListener("change", renderEmpresas);
$("#admOrdem").addEventListener("change", renderEmpresas);
$("#admBaixar").onclick = () => { if (adminLinhas) baixarEmpresas(); };
$("#admAtualizar").onclick = carregarAdmin;
$("#admPlanos").onclick = abrirPlanos;

/* ---------- aviso para todos ---------- */
async function lerAviso() {
  if (servidorLigado || !sb) return null;
  try { const { data, error } = await sb.rpc("aviso_atual"); return error ? null : (data || [])[0] || null; }
  catch (e) { return null; }
}

async function carregarAviso() {
  const a = await lerAviso(), chave = PREFIXO + "aviso-visto";
  let visto = "";
  try { visto = localStorage.getItem(chave); } catch (e) { /* sem armazenamento */ }
  $("#avisoBar").hidden = !a || visto === String(a.id);
  $("#avisoTxt").textContent = a ? a.texto : "";
  $("#avisoOk").onclick = () => {
    $("#avisoBar").hidden = true;
    try { localStorage.setItem(chave, String(a.id)); } catch (e) { /* sem armazenamento */ }
  };
}

async function mostrarAvisoNoAdmin() {
  const a = await lerAviso();
  $("#avAtual").textContent = a ? `No ar até ${dataCurta(a.ate)}: "${a.texto}"` : "Nenhum aviso no ar agora.";
  $("#avTirar").hidden = !a;
  if (!$("#avAte").value) $("#avAte").value = addDays(HOJE, 7);
}

$("#fmAviso").addEventListener("submit", e => {
  e.preventDefault();
  const texto = $("#avTexto").value.trim(), ate = $("#avAte").value;
  if (!texto) { toast("Escreva o aviso."); return; }
  if (!ate || ate < HOJE) { toast("Escolha uma data de hoje em diante."); return; }
  confirmar("Publicar o aviso?", `Todas as empresas vão ver até ${dBRy(ate)}: "${texto}"`, async () => {
    if (!await acaoAdmin("admin_avisar", { texto, ate }, "Aviso publicado.")) return;
    $("#avTexto").value = "";
    carregarAviso();
  });
});
$("#avTirar").onclick = async () => { if (await acaoAdmin("admin_avisar", { texto: "", ate: null }, "Aviso tirado do ar.")) carregarAviso(); };

/* ---------- ranking (supabase/ranking.sql) ---------- */
/* A lista traz só a posição. Os saldos são pedidos ao banco quando o administrador clica em "Mostrar saldos". */
let saldosAdmin = null, rankingAdmin = null, rankingPor = "lucro", pedidoRanking = 0;
async function carregarRanking() {
  const pedido = ++pedidoRanking;
  if (servidorLigado || !sb) { rankingAdmin = null; return; }
  const { data, error } = await sb.rpc("admin_ranking", { periodo: $("#rkPeriodo").value, por: rankingPor });
  if (pedido !== pedidoRanking) return; // trocou o filtro enquanto carregava
  if (error && rankingAdmin) toast("Não consegui atualizar o ranking: " + error.message);
  if (error) return;
  rankingAdmin = data || [];
  if (saldosAdmin) await carregarSaldos();
  renderRanking();
}

async function carregarSaldos() {
  const { data, error } = await sb.rpc("admin_saldos");
  if (error) { toast("Não consegui carregar os saldos: " + error.message); return; }
  saldosAdmin = new Map((data || []).map(s => [s.user_id, Number(s.saldo) || 0]));
}
const saldoHtml = v => `<b class="num ${classeValor(v >= 0)}">${fmt(v)}</b>`;

function mudancaRanking(r) {
  if (r.antes == null) return '<span class="chip mut">Novo</span>';
  const n = r.antes - r.posicao;
  if (!n) return '<span class="small muted">manteve</span>';
  return `<span class="chip ${n > 0 ? "in" : "out"}">${n > 0 ? "▲ subiu" : "▼ caiu"} ${Math.abs(n)}</span>`;
}

function renderRanking() {
  const periodo = $("#rkPeriodo").value;
  $$("#rkPor button").forEach(b => b.setAttribute("aria-pressed", b.dataset.por === rankingPor));
  $("#rkLista").innerHTML = rankingAdmin.map(r => {
    const l = linhaAdmin(r.user_id) || { user_id: r.user_id };
    return `<li><button type="button" class="adm-item" data-gerenciar="${esc(r.user_id)}">
      <span class="adm-pos p${r.posicao}">${r.posicao}º</span>
      <span class="adm-quem"><b>${esc(nomeEmpresa(l))}</b><span class="small muted">${esc(l.email || "")}</span></span>
      <span class="adm-rank-fim">${saldosAdmin && saldosAdmin.has(r.user_id) ? saldoHtml(saldosAdmin.get(r.user_id)) : ""}
      <span class="adm-chips">${rankingPor === "lucro" && !r.positivo ? '<span class="chip warn">Sem lucro</span>' : ""}${mudancaRanking(r)}</span></span></button></li>`;
  }).join("") || `<li>${vazio("Nenhuma empresa lançou nada nesse período.")}</li>`;
  $("#rkNota").textContent = (rankingPor === "lucro" ? "Lucro: o que entrou menos o que saiu, só do que já foi recebido ou pago. " : "Entradas: tudo o que a empresa já recebeu, sem descontar as saídas. ")
    + (periodo === "mes" ? "A mudança compara com o mês passado." : "A mudança compara com o fim do mês passado.")
    + (saldosAdmin ? " Saldo: quanto a empresa tem hoje, igual à tela Hoje dela. Não muda com o período nem define a posição." : "");
  $("#rkSaldos").textContent = saldosAdmin ? "Esconder saldos" : "Mostrar saldos";
  $("#rkSaldos").setAttribute("aria-pressed", Boolean(saldosAdmin));
  $("#rkTotal").hidden = !saldosAdmin;
  if (saldosAdmin) {
    const n = saldosAdmin.size, total = arred([...saldosAdmin.values()].reduce((a, v) => a + v, 0));
    $("#rkTotal").innerHTML = `<span>Saldo geral <span class="small muted">${n === 1 ? "1 empresa" : n + " empresas somadas"}</span></span>${saldoHtml(total)}`;
  }
}
$("#rkSaldos").onclick = async () => {
  if (saldosAdmin) saldosAdmin = null;
  else { $("#rkSaldos").disabled = true; await carregarSaldos(); $("#rkSaldos").disabled = false; }
  renderRanking();
};
$("#rkPor").addEventListener("click", e => {
  const b = e.target.closest("[data-por]");
  if (b && b.dataset.por !== rankingPor) { rankingPor = b.dataset.por; carregarRanking(); }
});
$("#rkPeriodo").addEventListener("change", carregarRanking);

/* ---------- equipe ---------- */
let equipeOk = false;
async function carregarEquipe() {
  equipeOk = false;
  if (servidorLigado || !sb) return;
  const { data, error } = await sb.rpc("admin_equipe");
  if (error) return;
  equipeOk = true;
  $("#admEquipe").innerHTML = data.map(a => `<div class="adm-item"><span class="adm-quem"><b>${esc(a.email)}</b><span class="small muted">último login: ${a.ultimo_login ? quandoCurto(a.ultimo_login) : "nunca entrou"}</span></span>
    ${a.voce ? '<span class="chip acc">Você</span>' : `<button type="button" class="btn sm danger" data-tirar-admin="${esc(a.email)}">Tirar</button>`}</div>`).join("");
}
$("#fmEquipe").addEventListener("submit", e => {
  e.preventDefault();
  const quem = $("#eqEmail").value.trim();
  if (!/^\S+@\S+\.\S+$/.test(quem)) { toast("Escreva um e-mail válido."); return; }
  confirmar("Dar acesso ao painel Admin?", `${quem} vai poder fazer tudo o que você faz aqui: ver todas as empresas, bloquear contas, criar senhas e tirar outros administradores.`,
    async () => { if (await acaoAdmin("admin_equipe_mudar", { quem, entrar: true }, "Administrador adicionado.")) $("#eqEmail").value = ""; });
});

/* ---------- histórico ---------- */
let historicoAdmin = [];
async function carregarHistorico() {
  const { data, error } = await sb.rpc("admin_ver_historico");
  historicoAdmin = data || [];
  if (error) $("#admHist").innerHTML = vazio("Não consegui carregar o histórico."); else renderHistorico();
}
function renderHistorico() {
  const busca = norm($("#admHistBusca").value || "");
  $("#admHist").innerHTML = historicoAdmin.filter(h => !busca || norm(`${h.acao} ${h.alvo || ""} ${h.detalhe || ""} ${h.admin}`).includes(busca)).map(h => `<div class="adm-hist">
      <span class="small muted">${quandoCurto(h.quando)}</span>
      <span><b>${esc(h.acao)}</b>${h.alvo ? " · " + esc(h.alvo) : ""}${h.detalhe ? ` <span class="muted">(${esc(h.detalhe)})</span>` : ""}<span class="small muted adm-autor">por ${esc(h.admin)}</span></span></div>`).join("")
    || vazio(busca ? "Nada encontrado." : "Nada feito ainda. Cada ação no painel aparece aqui.");
}
$("#admHistBusca").addEventListener("input", renderHistorico);

/* ---------- trocar a própria senha (Configurações) ---------- */
$("#fmSenha").addEventListener("submit", async e => {
  e.preventDefault();
  const senha = $("#cfSenhaNova").value;
  if (senha.length < 8) { toast("Use pelo menos 8 caracteres."); return; }
  if (senha !== $("#cfSenhaRep").value) { toast("As duas senhas não são iguais."); return; }
  let error;
  try { ({ error } = await sb.auth.updateUser({ password: senha })); } catch (x) { error = x; }
  if (error) { toast(error.code === "reauthentication_needed" ? "Por segurança, saia, entre de novo e troque a senha em seguida." : traduzErro(error)); return; }
  e.target.reset();
  toast("Senha trocada.");
});

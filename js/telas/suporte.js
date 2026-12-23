/* Suporte: a aba do cliente e a seção Suporte do painel Admin (supabase/suporte.sql).
   Sem o SQL instalado, no servidor próprio ou na demonstração sem conta, nada disso aparece. */
const SITUACAO_CHAMADO = { aberto: ["Aguardando resposta", "warn"], respondido: ["Respondida", "in"], resolvido: ["Resolvida", "mut"] };
const RESPOSTAS_PRONTAS = [
  ["Recebi, vou verificar", "Olá! Recebi sua mensagem e já vou verificar. Assim que tiver uma resposta, escrevo aqui."],
  ["Pedir mais detalhes", "Pode me contar em qual tela aconteceu e o que apareceu escrito? Assim consigo resolver mais rápido."],
  ["Atualizar a página", "Por favor, atualize a página (Ctrl + F5 no computador) e tente de novo. Se continuar, me avise aqui."],
  ["Acesso liberado", "Seu acesso foi liberado. Atualize a página e pode usar normalmente."],
  ["Resolvido", "Tudo certo! Se precisar de mais alguma coisa, é só responder aqui."],
];

function chipChamado(c, admin) {
  const [nome, cor] = SITUACAO_CHAMADO[c.status] || [c.status, "mut"];
  if (!admin && c.nao_lida) return '<span class="chip in">Nova resposta</span>';
  return `<span class="chip ${admin && c.status === "aberto" ? "out" : cor}">${admin && c.status === "aberto" ? "Esperando você" : nome}</span>`;
}

function itemChamado(c, aberto, admin) {
  return `<button type="button" class="sup-item ${c.id === aberto ? "on" : ""}" data-chamado="${c.id}">
    <span class="sup-linha"><b>${esc(admin ? c.empresa || c.email : c.assunto)}</b><span class="small muted">${quandoCurto(c.atualizado)}</span></span>
    ${admin ? `<span class="small">${esc(c.assunto)}</span><span class="small muted sup-ultima">${c.ultima_admin ? "Você: " : ""}${esc(c.ultima || "")}</span>` : ""}
    ${chipChamado(c, admin)}</button>`;
}

/* Só mexe na tela quando a conversa mudou, para não pular a rolagem de quem está lendo. */
function desenharMensagens(caixa, msgs, admin) {
  const html = msgs.map(m => `<div class="sup-msg ${m.de_admin === admin ? "minha" : ""}"><p>${esc(m.texto)}</p>
    <span class="small muted">${m.de_admin ? (admin ? esc(m.autor || "Equipe") : "Equipe Alívio") : admin ? "Cliente" : "Você"} · ${quandoCurto(m.criado)}</span></div>`).join("");
  if (caixa.conteudo === html) return;
  caixa.conteudo = html;
  caixa.innerHTML = html;
  caixa.scrollTop = caixa.scrollHeight;
}

/* ---------- cliente ---------- */
let meusChamados = null, chamadoCliente = null, enviandoSuporte = false;

/* A aba e os botões "Precisa de ajuda?" (topo e janela de planos) aparecem e somem juntos. */
function mostrarSuporte(sim) { $$("#t-suporte,[data-ajuda]").forEach(b => { b.hidden = !sim; }); }

async function carregarSuporte() {
  if (servidorLigado || !sb || !usuario || ehAdmin) { mostrarSuporte(false); return; }
  let r;
  try { r = await sb.rpc("suporte_meus"); } catch (e) { return; }
  if (r.error) { if (!meusChamados) mostrarSuporte(false); return; }
  meusChamados = r.data || [];
  mostrarSuporte(true);
  renderSuporte();
}

function renderSuporte() {
  const novas = meusChamados.filter(c => c.nao_lida).length, c = meusChamados.find(x => x.id === chamadoCliente);
  for (const s of ["#spBola", "#ajBola"]) { $(s).hidden = !novas; $(s).textContent = novas; }
  $("#spLista").innerHTML = meusChamados.map(x => itemChamado(x, chamadoCliente, false)).join("") || vazio("Suas conversas aparecem aqui.");
  $("#spTopo").innerHTML = c ? `<b>${esc(c.assunto)}</b>${chipChamado({ ...c, nao_lida: false }, false)}` : "<b>Nova conversa</b>";
  $("#spAssuntoBox").hidden = !!c;
  $("#spMsgs").hidden = !c;
  desenharMensagens($("#spMsgs"), c ? c.mensagens : [], false);
  if (c && c.nao_lida && $("#p-suporte").classList.contains("on") && !document.hidden) marcarLida(c);
}

async function marcarLida(c) {
  c.nao_lida = false;
  renderSuporte();
  await sb.rpc("suporte_lido", { chamado: c.id });
}

function abrirNoCliente(id) {
  if (id !== chamadoCliente) $("#spTexto").value = "";
  chamadoCliente = id;
  $("#spCaixa").classList.add("aberta");
  renderSuporte();
}
$("#spLista").addEventListener("click", e => { const b = e.target.closest("[data-chamado]"); if (b) abrirNoCliente(Number(b.dataset.chamado)); });
$("#spNova").onclick = () => { if (!meusChamados) return; abrirNoCliente(null); $("#spAssunto").focus(); };
/* Pedir ajuda abre a resposta nova, se tiver; sem conversa nenhuma, já abre o formulário. */
document.addEventListener("click", e => {
  if (!e.target.closest("[data-ajuda]") || !meusChamados) return;
  fecharModal("#mdPlanos");
  showTab("suporte");
  window.scrollTo({ top: 0 });
  const nova = meusChamados.find(c => c.nao_lida);
  if (nova) abrirNoCliente(nova.id);
  else if (!meusChamados.length) $("#spNova").click();
});
$("#spVoltar").onclick = () => $("#spCaixa").classList.remove("aberta");
$("#t-suporte").addEventListener("click", () => { if (meusChamados) carregarSuporte(); });
$("#fmSuporte").addEventListener("submit", async e => {
  e.preventDefault();
  if (enviandoSuporte || !meusChamados) return;
  const texto = $("#spTexto").value.trim(), assunto = $("#spAssunto").value.trim(), id = chamadoCliente;
  if (!id && !assunto) { toast("Escreva o assunto."); $("#spAssunto").focus(); return; }
  if (!texto) { toast("Escreva a mensagem."); $("#spTexto").focus(); return; }
  const botao = e.target.querySelector("button");
  enviandoSuporte = botao.disabled = true;
  let r;
  try { r = await (id ? sb.rpc("suporte_responder", { chamado: id, texto }) : sb.rpc("suporte_abrir", { assunto, texto })); } catch (x) { r = { error: x }; }
  enviandoSuporte = botao.disabled = false;
  if (r.error) { toast("Não deu certo: " + r.error.message); return; }
  $("#spTexto").value = $("#spAssunto").value = "";
  if (!id) chamadoCliente = Number(r.data);
  toast("Mensagem enviada.");
  carregarSuporte();
});

/* ---------- administrador ---------- */
let chamadoAberto = null;

async function carregarChamadosAdmin() {
  if (servidorLigado || !sb) { adminChamados = null; return; }
  const { data, error } = await sb.rpc("admin_suporte");
  if (error) { adminChamados = null; return; }
  adminChamados = data || [];
  renderChamados();
  if (chamadoAberto) await lerConversa(chamadoAberto);
}

function renderChamados() {
  const f = $("#asFiltro").value, lista = adminChamados.filter(c => !f || c.status === f);
  $("#asLista").innerHTML = lista.map(c => itemChamado(c, chamadoAberto, true)).join("")
    || vazio(f === "aberto" ? "Ninguém esperando resposta." : "Nenhuma conversa aqui.");
  const c = adminChamados.find(x => x.id === chamadoAberto);
  $("#fmAdmSuporte").hidden = !c;
  $("#asTopo").innerHTML = c ? `<span class="adm-quem"><b>${esc(c.assunto)}</b><span class="small muted">${esc(c.empresa || "Sem nome")} · ${esc(c.email)}</span></span>${chipChamado(c, true)}<span class="sp"></span>
      <button type="button" class="btn sm" data-gerenciar="${esc(c.user_id)}">Ver empresa</button>
      <button type="button" class="btn sm" id="asStatus">${c.status === "resolvido" ? "Reabrir" : "Resolver"}</button>` : "";
  if (!c) { $("#asMsgs").conteudo = null; $("#asMsgs").innerHTML = vazio("Escolha uma conversa para ler e responder."); }
}

async function lerConversa(id) {
  const { data, error } = await sb.rpc("admin_suporte_conversa", { chamado: id });
  if (chamadoAberto !== id) return; // abriu outra enquanto carregava
  if (error) { toast("Não consegui abrir a conversa: " + error.message); return; }
  desenharMensagens($("#asMsgs"), data || [], true);
}

function abrirChamado(id) {
  const c = (adminChamados || []).find(x => x.id === id);
  if (!c) return;
  if (id !== chamadoAberto) { $("#asTexto").value = ""; $("#asResolver").checked = false; $("#asMsgs").conteudo = null; $("#asMsgs").innerHTML = vazio("Carregando…"); }
  chamadoAberto = id;
  if ($("#asFiltro").value && $("#asFiltro").value !== c.status) $("#asFiltro").value = c.status;
  $("#asCaixa").classList.add("aberta");
  renderChamados();
  lerConversa(id);
}

$("#asPronta").innerHTML = '<option value="">Escolher…</option>' + RESPOSTAS_PRONTAS.map(([n], i) => `<option value="${i}">${n}</option>`).join("");
$("#asPronta").addEventListener("change", e => {
  const r = RESPOSTAS_PRONTAS[e.target.value];
  if (e.target.value !== "" && r) { const t = $("#asTexto"); t.value = (t.value.trim() ? t.value.trimEnd() + "\n\n" : "") + r[1]; t.focus(); }
  e.target.value = "";
});
$("#asLista").addEventListener("click", e => { const b = e.target.closest("[data-chamado]"); if (b) abrirChamado(Number(b.dataset.chamado)); });
$("#asFiltro").addEventListener("change", () => { if (adminChamados) renderChamados(); });
$("#asVoltar").onclick = () => $("#asCaixa").classList.remove("aberta");
$("#asTopo").addEventListener("click", e => {
  const c = e.target.closest("#asStatus") && adminChamados.find(x => x.id === chamadoAberto);
  if (!c) return;
  const novo = c.status === "resolvido" ? "aberto" : "resolvido";
  mudarChamado("admin_suporte_status", { chamado: c.id, novo }, novo === "resolvido" ? "Conversa resolvida." : "Conversa reaberta.");
});
async function mudarChamado(nome, dados, sucesso) {
  let r;
  try { r = await sb.rpc(nome, dados); } catch (e) { r = { error: e }; }
  if (r.error) { toast("Não deu certo: " + r.error.message); return false; }
  toast(sucesso);
  await carregarChamadosAdmin();
  renderAdmin();
  return true;
}
$("#fmAdmSuporte").addEventListener("submit", async e => {
  e.preventDefault();
  const texto = $("#asTexto").value.trim(), chamado = chamadoAberto;
  if (!texto) { toast("Escreva a resposta."); return; }
  const botao = e.target.querySelector("button");
  botao.disabled = true;
  if (await mudarChamado("admin_suporte_responder", { chamado, texto, resolver: $("#asResolver").checked }, "Resposta enviada.") && chamadoAberto === chamado) {
    $("#asTexto").value = "";
    $("#asResolver").checked = false;
  }
  botao.disabled = false;
});

/* Mensagem nova aparece sozinha: confere a cada minuto e ao voltar para a página. */
async function conferirSuporte() {
  if (document.hidden) return;
  if (ehAdmin) { if (adminChamados) { await carregarChamadosAdmin(); renderAdmin(); } } else if (meusChamados) carregarSuporte();
}
setInterval(conferirSuporte, 60000);
document.addEventListener("visibilitychange", conferirSuporte);

/* Ações do painel Admin: gerenciar uma conta, aviso para todos e histórico (supabase/admin.sql).
   Enquanto o SQL não for instalado, ou no servidor próprio, só aparece o que já existia em assinatura.js. */
let adminExtras = null, adminFiltro = "", contaAberta = null;

const FILTROS_ADMIN = {
  "": () => true,
  email: (l, x) => !!x && !x.email_confirmado,
  vencidas: l => situacaoAssinatura(l).estado === "vencida",
  cartao: l => situacaoAssinatura(l).estado === "sem_plano",
  bloqueadas: (l, x) => !!x && x.bloqueada,
};
const extraDe = l => (adminExtras && adminExtras.get(l.user_id)) || null;
const passaFiltroAdmin = l => FILTROS_ADMIN[adminFiltro](l, extraDe(l));

function chipsExtras(l) {
  const x = extraDe(l);
  if (!x) return "";
  return (x.bloqueada ? ' <span class="chip out">Bloqueada</span>' : "") + (x.email_confirmado ? "" : ' <span class="chip warn">E-mail pendente</span>');
}

async function carregarExtrasAdmin() {
  adminExtras = null;
  if (!servidorLigado && sb) {
    const { data, error } = await sb.rpc("admin_contas");
    if (!error) adminExtras = new Map((data || []).map(x => [x.user_id, x]));
  }
  $("#admFiltros").hidden = $("#admMais").hidden = !adminExtras;
  if (!adminExtras) { adminFiltro = ""; return; }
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

/* ---------- gerenciar uma conta ---------- */
function acaoConta(id, titulo, texto, botao, cls = "") {
  return `<div class="adm-acao"><span><b>${titulo}</b><span class="small muted">${texto}</span></span><button type="button" class="btn sm ${cls}" data-acao-conta="${id}">${botao}</button></div>`;
}

function desenharConta() {
  const l = (adminLinhas || []).find(x => x.user_id === contaAberta), x = l && extraDe(l);
  if (!x) { fecharModal("#mdConta"); return; }
  const s = situacaoAssinatura(l);
  $("#ctaTitulo").textContent = l.empresa || "Sem nome";
  $("#ctaInfo").innerHTML = `${esc(l.email || "")}<br>${chipSituacao(l)}${chipsExtras(l)}${x.administrador ? ' <span class="chip">Administrador</span>' : ""}
    <br><span class="small">Vence em ${dataCurta(s.ate)} · último login: ${x.ultimo_login ? dataCurta(x.ultimo_login) : "nunca entrou"} · ${l.lancamentos || 0} lançamentos</span>`;
  let html = "";
  if (!x.email_confirmado) html += acaoConta("email", "Confirmar o e-mail", "Libera a entrada de quem não recebeu a mensagem.", "Confirmar", "pri");
  html += acaoConta("dias", "Liberar dias", "Soma dias de acesso sem pagar.", "Liberar");
  if (x.cobranca) html += `<p class="small muted" style="margin:0">Essa conta é cobrada pelo Mercado Pago. Para mudar o vencimento, ela precisa cancelar a assinatura antes.</p>`;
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

function abrirConta(id) {
  contaAberta = id;
  $("#ctaSenha").hidden = true;
  $("#ctaSenhaTxt").value = "";
  abrirModal("#mdConta", "#ctaFechar");
  desenharConta();
}

document.addEventListener("click", e => {
  const g = e.target.closest("[data-gerenciar]");
  if (g) { abrirConta(g.dataset.gerenciar); return; }
  const a = e.target.closest("[data-acao-conta]"), l = a && (adminLinhas || []).find(x => x.user_id === contaAberta);
  if (l) ACOES_CONTA[a.dataset.acaoConta](l);
});
$("#ctaFechar").onclick = () => { $("#ctaSenhaTxt").value = ""; fecharModal("#mdConta"); };
$("#ctaCopiar").onclick = async () => {
  try { await navigator.clipboard.writeText($("#ctaSenhaTxt").value); toast("Senha copiada."); }
  catch (e) { $("#ctaSenhaTxt").select(); toast("Selecione e copie a senha."); }
};
$("#admFiltro").addEventListener("change", e => { adminFiltro = e.target.value; renderAdmin(); });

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

/* ---------- histórico ---------- */
async function carregarHistorico() {
  const { data, error } = await sb.rpc("admin_ver_historico");
  $("#admHist").innerHTML = error ? vazio("Não consegui carregar o histórico.") : (data || []).map(h => `<div class="adm-hist">
      <span class="small muted">${new Date(h.quando).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</span>
      <span><b>${esc(h.acao)}</b>${h.alvo ? " · " + esc(h.alvo) : ""}${h.detalhe ? ` <span class="muted">(${esc(h.detalhe)})</span>` : ""}</span></div>`).join("")
    || vazio("Nada feito ainda. Cada ação sua no painel aparece aqui.");
}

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

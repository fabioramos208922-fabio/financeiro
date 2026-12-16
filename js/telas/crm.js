/* CRM Trilha Certa: cartão de conexão (Configurações) e busca de recebimentos (Importar extrato).
   Fala com a função supabase/functions/crm-recebimentos, que guarda a chave e só lê o CRM.
   Passo a passo: docs/INTEGRACAO-CRM.md. */
let crmPerguntado = false, crm = null; // crm: null enquanto a função não respondeu

async function chamarCrm(body) {
  const { data, error } = await sb.functions.invoke("crm-recebimentos", { body });
  if (!error) return data;
  const corpo = error.context && error.context.json ? await error.context.json().catch(() => null) : null;
  throw new Error((corpo && corpo.erro) || "O CRM não respondeu. Tente de novo em instantes.");
}

/* A chave que o CRM usa para ler o caixa: a ativa com uso mais recente (de preferência com CRM no nome). */
function chaveDoCrm() {
  const usadas = chavesLista.filter(c => !c.revogada && c.ultimo_uso && /crm/i.test(c.nome));
  return usadas.sort((a, b) => b.ultimo_uso.localeCompare(a.ultimo_uso))[0] || null;
}

let ccAberto = false;
function desenharCrm() {
  const logado = integracaoLigada(), pagamentos = logado && !!crm && crm.conectado, caixa = logado ? chaveDoCrm() : null;
  $("#crmCard").hidden = !pagamentos;
  $("#ccCard").hidden = !(logado && (crm || chavesOk));
  if ($("#ccCard").hidden) return;
  const ligado = pagamentos || !!caixa;
  $("#ccEstado").textContent = ligado ? "Conectado" : "Desconectado";
  $("#ccEstado").className = "chip" + (ligado ? " in" : "");
  $("#ccCaixa").textContent = caixa ? "Conectado" : "Desligado";
  $("#ccCaixa").className = "chip" + (caixa ? " in" : "");
  $("#ccCaixaInfo").textContent = caixa
    ? `Último acesso do CRM em ${new Date(caixa.ultimo_uso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`
    : "Gere uma chave com o nome CRM em Integrações (MCP), logo abaixo, e cole no CRM.";
  $("#ccInfo").textContent = pagamentos
    ? `${crm.url} · chave …${crm.final} · desde ${new Date(crm.desde).toLocaleDateString("pt-BR")}`
    : "Opcional: traz o que foi pago no CRM para você conferir e lançar.";
  $("#ccPagOk").hidden = !pagamentos;
  $("#ccAbrir").hidden = pagamentos || !crm;
  $("#ccAbrir").textContent = ccAberto ? "Fechar" : "Ligar";
  $("#ccAbrir").setAttribute("aria-expanded", ccAberto);
  $("#ccForm").hidden = pagamentos || !ccAberto;
  $("#ccLigado").hidden = !pagamentos;
}

function renderCrm() {
  desenharCrm();
  if (!integracaoLigada() || crmPerguntado) return;
  crmPerguntado = true;
  $("#crmDe").value = addDays(HOJE, -30);
  $("#crmAte").value = HOJE;
  chamarCrm({ acao: "estado" }).then(r => { crm = r; desenharCrm(); })
    .catch(() => { /* função não publicada: os cartões continuam escondidos */ });
}

/* Trava o botão enquanto o pedido corre e mostra o resultado no aviso do cartão. */
async function comBotao(sel, texto, avisoSel, acao) {
  const b = $(sel), antes = b.textContent, aviso = $(avisoSel);
  if (b.disabled) return;
  b.disabled = true;
  b.textContent = texto;
  aviso.hidden = true;
  let msg;
  try { msg = await acao(); } catch (e) { msg = e.message; }
  b.disabled = false;
  b.textContent = antes;
  aviso.textContent = msg || "";
  aviso.hidden = !msg;
}

/* ---------- conexão ---------- */
$("#ccAbrir").onclick = () => {
  ccAberto = !ccAberto;
  $("#ccAviso").hidden = true;
  desenharCrm();
  if (ccAberto) $("#ccUrl").focus();
};
/* Conectou no CRM em outra aba: ao voltar, o estado se atualiza sozinho. */
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && integracaoLigada() && !$("#ccCard").hidden) listarChaves();
});
$("#ccForm").addEventListener("submit", e => {
  e.preventDefault();
  if (!integracaoLigada()) return;
  comBotao("#ccConectar", "Testando a conexão…", "#ccAviso", async () => {
    crm = await chamarCrm({ acao: "conectar", url: $("#ccUrl").value.trim(), chave: $("#ccChave").value.trim() });
    $("#ccForm").reset();
    ccAberto = false;
    desenharCrm();
    return "CRM conectado. Os pagamentos estão em Importar extrato.";
  });
});
$("#ccTestar").onclick = () => comBotao("#ccTestar", "Testando…", "#ccAviso", async () => {
  await chamarCrm({ acao: "testar" });
  return "A conexão está funcionando.";
});
$("#ccDesligar").onclick = () => confirmar("Desconectar o CRM?",
  "O Alívio apaga a chave e para de buscar pagamentos. O que já foi lançado continua aqui.",
  () => comBotao("#ccDesligar", "Desconectando…", "#ccAviso", async () => {
    crm = await chamarCrm({ acao: "desconectar" });
    desenharCrm();
    return "CRM desconectado.";
  }));
$("#ccVer").onclick = () => { showTab("extrato"); $("#crmCard").scrollIntoView({ behavior: "smooth", block: "start" }); };

/* ---------- recebimentos ---------- */
$("#crmBuscar").onclick = () => {
  if (!cfg || !integracaoLigada()) return;
  comBotao("#crmBuscar", "Buscando…", "#crmAviso", async () => {
    const r = await chamarCrm({ acao: "listar", de: $("#crmDe").value, ate: $("#crmAte").value });
    if (!integracaoLigada()) return ""; // entrou na demonstração enquanto buscava
    limparImportacao();
    if (r.recebimentos.length) mostrarImportacao(prepararCrm(r.recebimentos, allItens(), contatos()));
    return [
      r.ilegiveis ? `Ficaram de fora por falta de data, valor ou identificação: ${r.ilegiveis}.` : "",
      r.cortado ? "Há mais recebimentos do que cabem numa busca. Escolha um período menor." : "",
      !r.recebimentos.length && !r.ilegiveis ? "Nenhum recebimento no CRM nesse período." : "",
    ].filter(Boolean).join(" ");
  });
};

/* Cartão "Integrações (MCP)" em Configurações: gera e revoga chaves de leitura para o CRM ou o Claude.
   A chave é criada no banco (supabase/integracao.sql) e mostrada uma vez só; o servidor MCP
   é a função supabase/functions/mcp. Passo a passo: docs/INTEGRACAO-MCP.md. */
let chavesCarregadas = false, gerandoChave = false, chavesOk = false, chavesLista = [];
const urlMcp = () => (typeof SUPABASE_URL === "string" && SUPABASE_URL ? SUPABASE_URL.replace(/\/+$/, "") + "/functions/v1/mcp" : "");
const integracaoLigada = () => typeof usuario !== "undefined" && !!usuario && !demo && !!sb && !(typeof servidorLigado !== "undefined" && servidorLigado);

function renderIntegracoes() {
  const ligada = integracaoLigada();
  // só aparece depois que o banco respondeu (sem supabase/integracao.sql instalado, fica escondido)
  $("#igCard").hidden = !(ligada && chavesOk);
  if (!ligada) return;
  $("#igUrl").value = urlMcp();
  if (!chavesCarregadas) { chavesCarregadas = true; listarChaves(); }
}

async function listarChaves() {
  const caixa = $("#igLista");
  const { data, error } = await sb.rpc("minhas_chaves_integracao");
  if (error) { chavesOk = false; $("#igCard").hidden = true; return; }
  chavesOk = true;
  chavesLista = data;
  desenharCrm();
  $("#igCard").hidden = !integracaoLigada();
  const quando = iso => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "nunca");
  caixa.innerHTML = data.length
    ? `<ul class="ig-chaves">${data.map(c => `<li class="${c.revogada ? "revogada" : ""}">
        <div class="ig-info"><b>${esc(c.nome)}</b> <span class="small muted">…${esc(c.final)}</span>
          <small>Criada em ${quando(c.criada)} · último uso: ${quando(c.ultimo_uso)}${c.revogada ? " · revogada" : ""}</small></div>
        ${c.revogada ? "" : `<button type="button" class="btn sm danger" data-revogar="${esc(c.id)}" data-nome="${esc(c.nome)}">Revogar</button>`}</li>`).join("")}</ul>`
    : `<p class="small muted" style="margin:0">Nenhuma chave ainda.</p>`;
}

async function copiarCampo(sel, msg) {
  const campo = $(sel);
  try { await navigator.clipboard.writeText(campo.value); toast(msg); }
  catch (e) { campo.select(); toast("Selecionei o texto: copie com Ctrl+C ou segurando o dedo."); }
}

$("#igCopiarUrl").onclick = () => copiarCampo("#igUrl", "Endereço copiado");
$("#igCopiarChave").onclick = () => copiarCampo("#igChave", "Chave copiada. Guarde em lugar seguro.");
$("#igGerar").onclick = async () => {
  if (gerandoChave || !integracaoLigada()) return;
  gerandoChave = true;
  $("#igGerar").disabled = true;
  try {
    const { data, error } = await sb.rpc("gerar_chave_integracao", { nome: $("#igNome").value.trim() });
    if (error) throw error;
    $("#igChave").value = data;
    $("#igNova").hidden = false;
    $("#igNome").value = "";
    toast("Chave criada");
    await listarChaves();
  } catch (e) {
    toast("Não deu certo: " + ((e && e.message) || "tente de novo"));
  } finally {
    gerandoChave = false;
    $("#igGerar").disabled = false;
  }
};
document.addEventListener("click", e => {
  const b = e.target.closest("[data-revogar]");
  if (!b) return;
  confirmar("Revogar chave?", `"${b.dataset.nome}" perde o acesso na hora. Quem usa essa chave precisa de uma nova.`, async () => {
    const { error } = await sb.rpc("revogar_chave_integracao", { alvo: b.dataset.revogar });
    if (error) { toast("Não deu certo: " + error.message); return; }
    $("#igNova").hidden = true;
    toast("Chave revogada");
    listarChaves();
  });
});

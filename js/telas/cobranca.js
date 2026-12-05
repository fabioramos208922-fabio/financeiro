/* Cartão "Cobrança automática no WhatsApp" (Configurações).
   Quem envia é a rotina diária no Supabase (supabase/functions/cobranca-whatsapp);
   aqui ficam a configuração, a prévia do dia, o teste e os últimos envios.
   As regras são as mesmas da rotina: o arquivo é importado daqui também. */
let regrasCob = null;
const carregarRegras = () => regrasCob || (regrasCob =
  import(new URL("supabase/functions/cobranca-whatsapp/regras.js", document.baseURI).href));

const MOTIVO_COB = { antes: "lembrete antes de vencer", hoje: "vence hoje", atrasado: "atrasado" };
const nuvemLigada = () => typeof usuario !== "undefined" && !!usuario && !demo;

/* O que está no formulário agora (a prévia acompanha antes de salvar). */
function rascunhoCobranca() {
  return {
    ligado: $("#cbLigado").checked,
    diasAntes: Number($("#cbAntes").value),
    noDia: $("#cbNoDia").checked,
    atraso: Number($("#cbAtraso").value),
    pix: $("#cbPix").value.trim(),
  };
}

function renderCobranca() {
  const foco = document.activeElement;
  carregarRegras().then(r => {
    const o = { ...r.PADRAO_COBRANCA, ...(cfg.cobrancaAuto || {}) };
    if (!(foco && foco.closest && foco.closest("#cbCard"))) {
      $("#cbLigado").checked = o.ligado;
      $("#cbAntes").value = String(o.diasAntes);
      $("#cbNoDia").checked = o.noDia;
      $("#cbAtraso").value = String(o.atraso);
      $("#cbPix").value = o.pix || "";
    }
    $("#cbEstado").textContent = o.ligado ? "Ligada" : "Desligada";
    $("#cbEstado").className = "chip" + (o.ligado ? " in" : "");

    const aviso = demo ? "Na demonstração nada é enviado. A prévia abaixo mostra quem receberia hoje."
      : !nuvemLigada() ? "Para enviar de verdade, o login (Supabase) e a rotina do WhatsApp precisam estar ligados. O passo a passo está em supabase/LEIA-ME.md, na parte \"Cobrança automática\". Enquanto isso, a prévia mostra quem receberia hoje."
      : "";
    $("#cbAviso").hidden = !aviso;
    $("#cbAviso").textContent = aviso;
    $("#cbTesteBox").hidden = !nuvemLigada();

    desenharPrevia(r);
    if (nuvemLigada()) carregarEnvios();
  }).catch(e => {
    console.error(e);
    $("#cbPrevia").innerHTML = vazio("Não consegui carregar as regras da cobrança. Aperte Ctrl+F5.");
  });
}

function desenharPrevia(r) {
  const o = { ...rascunhoCobranca(), ligado: true };   // mostra mesmo desligada, para a pessoa ver antes de ligar
  const lista = r.escolherCobrancas(allItens(), contatos(), o, HOJE);
  const semTel = contatos().filter(c => !c.semCobranca && !r.telefoneWhats(c.tel)
    && allItens().some(l => l.contatoId === c.id && ehEntrada(l) && l.status === "previsto")).length;
  const notaTel = semTel ? `<p class="small muted">${semTel} cliente${semTel > 1 ? "s" : ""} com valor em aberto sem WhatsApp cadastrado. Cadastre em Clientes e fornecedores.</p>` : "";
  if (!lista.length) { $("#cbPrevia").innerHTML = vazio("Hoje ninguém receberia mensagem com essas opções.") + notaTel; return; }
  $("#cbPrevia").innerHTML = `<div class="cb-lista">${lista.map(cob => `
    <details class="cb-item"><summary><b>${esc(cob.contato.nome)}</b> <span class="chip${cob.motivo === "atrasado" ? " out" : cob.motivo === "hoje" ? " warn" : ""}">${MOTIVO_COB[cob.motivo]}</span><span class="sp"></span><span class="num">${fmt(cob.total)}</span></summary>
      <pre class="cb-msg">${esc(r.textoCobranca(cob, cfg.nome, o, HOJE))}</pre></details>`).join("")}</div>${notaTel}`;
}

async function carregarEnvios() {
  if (!sb) { $("#cbEnvios").innerHTML = vazio("O envio automático pelo WhatsApp ainda está sendo levado para o servidor novo."); return; }
  const { data, error } = await sb.from("cobrancas_enviadas")
    .select("contato_nome,dia,motivo,total,status,erro").order("criado", { ascending: false }).limit(10);
  if (error) { $("#cbEnvios").innerHTML = vazio("A tabela de envios ainda não existe. Rode o supabase/cobranca.sql."); return; }
  const rotuloStatus = { enviada: "enviada", erro: "erro", enviando: "enviando" };
  $("#cbEnvios").innerHTML = data.length ? `<div class="cb-lista">${data.map(e => `
    <div class="cb-linha"><span class="small muted num">${dBR(e.dia)}</span> <b>${esc(e.contato_nome || "")}</b> <span class="small muted">${MOTIVO_COB[e.motivo] || ""}</span><span class="sp"></span>
      <span class="num">${fmt(Number(e.total) || 0)}</span> <span class="chip ${e.status === "enviada" ? "in" : e.status === "erro" ? "out" : ""}" ${e.erro ? `title="${esc(e.erro)}"` : ""}>${rotuloStatus[e.status] || esc(e.status)}</span></div>`).join("")}</div>`
    : vazio("Nenhuma mensagem enviada ainda.");
}

$("#cbCard").addEventListener("input", e => {
  if (cfg && e.target.closest(".fg, .switch")) carregarRegras().then(desenharPrevia);
});

$("#cbSalvar").onclick = () => {
  if (!cfg) return;
  const o = rascunhoCobranca();
  if (o.ligado && !o.diasAntes && !o.noDia && !o.atraso) { toast("Escolha pelo menos um momento para mandar a mensagem"); return; }
  if (demo) { toast("Na demonstração nada é salvo"); return; }
  cfg.cobrancaAuto = o;
  persist("cfg");
  render();
  toast(o.ligado ? (nuvemLigada() ? "Cobrança automática ligada" : "Salvo. Falta ligar o login e a rotina para enviar de verdade") : "Cobrança automática desligada");
};

$("#cbTestar").onclick = async () => {
  const tel = $("#cbTesteTel").value.trim();
  if (!telefoneWhats(tel)) { toast("Telefone com DDD, por exemplo (75) 99999-0000"); return; }
  if (!sb) { toast("O envio pelo WhatsApp ainda está sendo levado para o servidor novo."); return; }
  const b = $("#cbTestar");
  b.disabled = true;
  try {
    const { data, error } = await sb.functions.invoke("cobranca-whatsapp", { body: { acao: "teste", tel } });
    let erro = data && data.erro;
    if (error) erro = (error.context && await error.context.json().then(j => j.erro).catch(() => "")) || "A rotina do WhatsApp não respondeu. Confira se ela foi publicada no Supabase.";
    toast(erro || "Mensagem de teste enviada. Confira no WhatsApp.");
  } finally { b.disabled = false; }
};

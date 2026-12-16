/* Recebimentos do CRM: cliente MCP (só leitura) e tradução para o formato do Alívio.
   Puro, sem Deno nem banco: testado em testes/testes.js. */
export const LIMITE = 500;          // máximo que o CRM devolve por consulta
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const FORMA = {
  pix: "pix", dinheiro: "dinheiro", transferencia: "transferencia",
  cartao_credito: "credito", credito: "credito", cartao_debito: "debito", debito: "debito",
};

/* Confere o período pedido pela tela. Devolve a mensagem de erro, ou "" se está certo. */
export function erroPeriodo(de, ate) {
  const existe = d => DIA.test(String(d)) && !isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
  if (!existe(de) || !existe(ate)) return "Escolha as duas datas.";
  if (de > ate) return "A data inicial precisa ser antes da final.";
  if ((Date.parse(ate) - Date.parse(de)) / 864e5 > 365) return "Escolha um período de até um ano.";
  return "";
}

/* Data de hoje no Brasil (UTC-3). */
export const hojeBrasil = (agora = new Date()) => new Date(agora.getTime() - 3 * 3600000).toISOString().slice(0, 10);

/* Endereço do MCP do CRM: https, porta padrão e um site público. Quem digita é a pessoa, então endereços
   internos (IP, localhost) são recusados. Devolve null se não serve. */
export function limparUrl(v) {
  let u;
  try { u = new URL(String(v || "").trim()); } catch { return null; }
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (u.protocol !== "https:" || u.username || u.password || u.port || u.hash) return null;
  if (!h.includes(".") || h.includes(":") || /^[\d.]+$/.test(h) || /\.(localhost|local|internal|lan|home|arpa)$/.test(h)) return null;
  return u.toString();
}

/* Confere o formato da chave. Devolve a mensagem de erro, ou "" se está certo. */
export function erroChave(k) {
  if (/^crm_site_/.test(k)) return "Essa é a chave do formulário do site. Crie uma do tipo Sistema, com a permissão Ler dados.";
  if (/^alv_/.test(k)) return "Essa é a chave do Alívio. Aqui vai a chave do CRM, que começa com crm_.";
  return /^crm_[0-9a-f]{48}$/.test(k) ? "" : "A chave do CRM começa com crm_ e tem 52 caracteres. Copie de novo.";
}

/* O CRM manda data e hora em UTC; aqui vale o dia no Brasil (UTC-3). */
export function diaBrasil(v) {
  if (typeof v !== "string") return null;
  if (DIA.test(v)) return v;
  const t = Date.parse(v);
  return isNaN(t) ? null : new Date(t - 3 * 3600000).toISOString().slice(0, 10);
}

const primeiro = (o, ...nomes) => nomes.map(n => o[n]).find(v => v !== undefined && v !== null && v !== "");
const nomeDe = v => String((v && typeof v === "object" ? primeiro(v, "nome", "titulo") : v) ?? "").trim().slice(0, 80);

/* Um pagamento do CRM -> { id, data, valor, forma, cliente, desc }, ou null quando falta o essencial.
   Sem id não dá para garantir que não vai duplicar, então o item também não é aceito. */
export function traduzir(p) {
  if (!p || typeof p !== "object") return null;
  const id = primeiro(p, "id", "pagamento_id", "recebimento_id"), data = diaBrasil(primeiro(p, "recebido_em", "data", "pago_em"));
  const bruto = primeiro(p, "valor", "valor_recebido"), valor = typeof bruto === "number" || /^\d+(\.\d+)?$/.test(bruto || "") ? Number(bruto) : NaN;
  if (!id || !data || !(valor > 0)) return null;
  const forma = String(primeiro(p, "forma", "forma_de_pagamento", "forma_pagamento") || "").toLowerCase();
  const cliente = nomeDe(primeiro(p, "cliente", "contato", "cliente_nome", "contato_nome"));
  const titulo = nomeDe(primeiro(p, "oportunidade", "titulo", "oportunidade_titulo", "descricao"));
  return {
    id: String(id).slice(0, 80), data, valor: Math.round(valor * 100) / 100,
    forma: Object.hasOwn(FORMA, forma) ? FORMA[forma] : "outra", cliente,
    desc: [...new Set([titulo, cliente].filter(Boolean))].join(" · ") || "Recebimento do CRM",
  };
}

const desfeito = p => !!p && /estorn|cancel|refund/i.test(String(primeiro(p, "status", "situacao") || ""));

/* Resposta de listar_recebimentos -> o que a tela usa. */
export function traduzirLista(r, limite = LIMITE) {
  if (!r || !Array.isArray(r.recebimentos)) throw new Error("o CRM respondeu num formato que o Alívio não conhece");
  const validos = r.recebimentos.filter(p => !desfeito(p)), lista = validos.map(traduzir);
  return {
    recebimentos: lista.filter(Boolean),
    ilegiveis: lista.filter(x => !x).length,
    cortado: r.recebimentos.length >= limite || Number(r.quantidade) > r.recebimentos.length,
  };
}

/* ---------- MCP (Streamable HTTP) ---------- */
const naoEhCrm = () => new Error("esse endereço não respondeu como o MCP do CRM");
const lerJson = s => { try { return JSON.parse(s); } catch { throw naoEhCrm(); } };

/* A resposta vem em JSON ou em SSE (linhas "data:"). Acha a mensagem do pedido. */
export function lerResposta(texto, tipo, id) {
  let msgs;
  if (/text\/event-stream/i.test(tipo || "")) {
    msgs = texto.split(/\r?\n\r?\n/)
      .map(ev => ev.split(/\r?\n/).filter(l => l.startsWith("data:")).map(l => l.slice(5).trim()).join("\n"))
      .filter(Boolean).map(lerJson).flat();
  } else msgs = [lerJson(texto)].flat();
  const m = msgs.find(x => x && x.id === id);
  if (!m) throw new Error("o CRM não respondeu ao pedido");
  if (m.error) throw new Error(String(m.error.message || "o CRM recusou o pedido").slice(0, 200));
  return m.result;
}

/* Conteúdo de uma ferramenta: structuredContent ou o JSON que vem como texto. */
export function conteudo(result) {
  const txt = ((result && result.content) || []).filter(c => c.type === "text").map(c => c.text).join("\n");
  if (result && result.isError) throw new Error(txt.slice(0, 200) || "o CRM recusou o pedido");
  return (result && result.structuredContent) || lerJson(txt);
}

/* Só chama listar_recebimentos: nada aqui escreve no CRM. */
export async function buscarRecebimentos({ url, token, de, ate, limite = LIMITE, buscar = fetch }) {
  let sessao = "", versao = "";
  const enviar = async (msg) => {
    // o servidor do CRM pode estar dormindo e levar quase um minuto para acordar
    const r = await buscar(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(60000),
      headers: {
        "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}`,
        ...(sessao ? { "Mcp-Session-Id": sessao } : {}), ...(versao ? { "MCP-Protocol-Version": versao } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", ...msg }),
    }).catch(() => { throw new Error("o CRM não respondeu. Confira o endereço e tente de novo"); });
    const texto = await r.text();
    if (r.status === 401 || r.status === 403) throw new Error("o CRM não aceitou a chave. Confira se ela não foi revogada");
    if (!r.ok) throw new Error(`o CRM respondeu com erro ${r.status}. Confira o endereço`);
    sessao = r.headers.get("mcp-session-id") || sessao;
    return msg.id === undefined ? null : lerResposta(texto, r.headers.get("content-type"), msg.id);
  };
  const ini = await enviar({ id: 1, method: "initialize", params: {
    protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "alivio", version: "1.0.0" } } });
  versao = (ini && ini.protocolVersion) || "";
  await enviar({ method: "notifications/initialized" });
  return traduzirLista(conteudo(await enviar({ id: 2, method: "tools/call",
    params: { name: "listar_recebimentos", arguments: { de, ate, limite } } })), limite);
}

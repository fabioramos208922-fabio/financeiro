/* Servidor MCP do Alívio: ferramentas SOMENTE DE LEITURA e o protocolo MCP (JSON-RPC 2.0).
   Funções puras: recebem os documentos da conta (cfg e meses) e devolvem respostas.
   Os cálculos vêm de dominio.js, gerado de js/dominio: os números batem com os do site.
   Testado em testes/testes.js. */
import * as D from "./dominio.js";

export const VERSAO = "1.0.0";
const PROTOCOLOS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const LIMITE_MAX = 200;

/* ---------- dados da conta ---------- */
/* Linhas da tabela documentos -> { cfg, itens }. */
export function montarDados(linhas) {
  let cfg = {}, itens = [];
  for (const r of linhas || []) {
    if (r.id === "cfg") cfg = r.dados || {};
    else if (/^m-\d{4}-\d{2}$/.test(r.id)) itens = itens.concat(Array.isArray(r.dados && r.dados.itens) ? r.dados.itens : []);
  }
  cfg = { saldoInicial: 0, saldoData: "1900-01-01", ...cfg };
  itens = itens.filter(l => l && typeof l.data === "string" && Number.isFinite(Number(l.valor)))
    .map(l => ({ ...l, valor: Number(l.valor) }));
  cfg.saldoData = D.inicioDoSaldo(itens, cfg);
  return { cfg, itens };
}

/* Data de hoje no Brasil (UTC-3), como no site. */
export function hojeBrasil(agora = new Date()) {
  return new Date(agora.getTime() - 3 * 3600000).toISOString().slice(0, 10);
}

/* ---------- ajudantes ---------- */
const DATA = /^\d{4}-\d{2}-\d{2}$/, MES = /^\d{4}-\d{2}$/;
const r2 = v => D.arred(v);
class ErroParametro extends Error {}
const falha = msg => { throw new ErroParametro(msg); };
function data(v, nome) { if (v === undefined || v === null || v === "") return undefined; if (!DATA.test(String(v))) falha(`${nome} precisa ser AAAA-MM-DD`); return String(v); }
function inteiro(v, nome, min, max, padrao) {
  if (v === undefined || v === null || v === "") return padrao;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) falha(`${nome} precisa ser um número inteiro de ${min} a ${max}`);
  return n;
}
function texto(v, max = 120) { return v === undefined || v === null ? "" : String(v).slice(0, max).trim(); }
function opcao(v, nome, validas) { if (v === undefined || v === null || v === "") return undefined; if (!validas.includes(v)) falha(`${nome} precisa ser: ${validas.join(", ")}`); return v; }
const soDigitos = s => String(s || "").replace(/\D/g, "");

function contexto(dados, hoje) {
  const { cfg, itens } = dados;
  D.aplicarPersonalizadas(cfg.personalizadas); // nomes das formas e categorias criadas pela pessoa
  const contatos = Array.isArray(cfg.contatos) ? cfg.contatos : [];
  const porId = new Map(contatos.map(c => [c.id, c]));
  const ritmo = cfg.projRitmo === false ? null : D.ritmoCaixa(itens, hoje);
  const comImposto = its => (its.some(l => l.auto) ? its : its.concat(D.impostoEstimado(its, cfg.imposto, hoje, null)));
  return { cfg, itens, hoje, porId, ritmo, comImposto };
}

/* Lançamento como sai do MCP: sem campos internos. */
function saida(l, ctx) {
  const c = l.contatoId && ctx.porId.get(l.contatoId);
  return {
    data: l.data, tipo: l.tipo, status: l.status === "previsto" ? (l.tipo === "entrada" ? "a receber" : "a pagar") : "feito",
    valor: r2(l.valor), descricao: l.desc || "",
    categoria: l.tipo === "entrada" ? D.FORMAS[l.forma] || "Outra entrada" : D.CATS[l.cat] || "Sem categoria",
    ...(c ? { contato: c.nome } : {}), ...(l.parcela ? { parcela: l.parcela } : {}),
    ...(l.status === "previsto" && l.data < ctx.hoje ? { vencido: true } : {}),
  };
}

function situacaoCaixa(ctx, fim) {
  const ser = D.serie(ctx.comImposto(ctx.itens), ctx.cfg, ctx.hoje, ctx.hoje, fim, ctx.ritmo), a = D.analisa(ser);
  const apertado = a.min && a.fim && a.min.v < Math.max(a.fim.v * 0.15, 500) && a.min.d !== ctx.hoje;
  return { ser, a, estado: a.primeiroNeg ? "vai faltar dinheiro" : apertado ? "atenção" : "saudável" };
}

function contas(ctx, tipo, a) {
  const ate = data(a.ate, "ate"), so = a.so_vencidas === true, limite = inteiro(a.limite, "limite", 1, LIMITE_MAX, 50);
  const lista = ctx.itens.filter(l => l.status === "previsto" && l.tipo === tipo && (!ate || l.data <= ate) && (!so || l.data < ctx.hoje))
    .sort((x, y) => x.data.localeCompare(y.data));
  const vencidas = lista.filter(l => l.data < ctx.hoje);
  return {
    hoje: ctx.hoje, total: r2(D.soma(lista)), quantidade: lista.length,
    vencido: { total: r2(D.soma(vencidas)), quantidade: vencidas.length },
    contas: lista.slice(0, limite).map(l => saida(l, ctx)), ...(lista.length > limite ? { mostrando: limite } : {}),
  };
}

/* ---------- ferramentas ---------- */
export const FERRAMENTAS = [
  {
    name: "resumo_financeiro",
    title: "Resumo financeiro de hoje",
    description: "Saldo de hoje, previsão para o fim do mês, menor saldo nos próximos 30 dias, se vai faltar dinheiro, resultado do mês e totais a pagar e a receber. Use primeiro para ter a visão geral.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    executar(ctx) {
      const mk = D.monthKey(ctx.hoje), fimMes = D.endOfMonth(ctx.hoje), em30 = D.addDays(ctx.hoje, 30);
      const saldo = D.saldoRealizado(ctx.itens, ctx.cfg, ctx.hoje);
      const mes = situacaoCaixa(ctx, fimMes), p30 = situacaoCaixa(ctx, em30);
      const r = D.resumoMes(D.itensResultado(ctx.itens, ctx.cfg.imposto, ctx.hoje, ctx.cfg.saldoData), mk);
      const receber = contas(ctx, "entrada", { limite: 1 }), pagar = contas(ctx, "saida", { limite: 1 });
      const estados = [p30.estado, mes.estado];
      return {
        empresa: ctx.cfg.nome || "", hoje: ctx.hoje,
        situacao: estados.includes("vai faltar dinheiro") ? "vai faltar dinheiro" : estados.includes("atenção") ? "atenção" : "saudável",
        saldo_hoje: saldo,
        previsao_fim_do_mes: { data: fimMes, saldo: mes.a.fim.v },
        menor_saldo_30_dias: { data: p30.a.min.d, saldo: p30.a.min.v },
        ...(p30.a.primeiroNeg ? { fica_negativo_em: p30.a.primeiroNeg.d } : {}),
        mes_atual: { mes: mk, entradas: r2(r.entradas), saidas: r2(r.saidas), resultado: r2(r.resultado),
          ainda_a_receber: r2(r.prevEntrada), ainda_a_pagar: r2(r.prevSaida) },
        a_receber: { total: receber.total, quantidade: receber.quantidade, atrasado: receber.vencido.total },
        a_pagar: { total: pagar.total, quantidade: pagar.quantidade, vencido: pagar.vencido.total },
        projecao_estima_pelo_ritmo: ctx.ritmo !== null,
      };
    },
  },
  {
    name: "contas_a_receber",
    title: "Contas a receber",
    description: "Valores que ainda vão entrar (a receber), da mais antiga para a mais nova, com cliente, parcela e se está atrasada.",
    inputSchema: { type: "object", additionalProperties: false, properties: {
      ate: { type: "string", description: "Só até esta data (AAAA-MM-DD)" },
      so_vencidas: { type: "boolean", description: "true para só as atrasadas" },
      limite: { type: "integer", minimum: 1, maximum: LIMITE_MAX, default: 50 },
    } },
    executar: (ctx, a) => contas(ctx, "entrada", a),
  },
  {
    name: "contas_a_pagar",
    title: "Contas a pagar",
    description: "Contas que ainda vão sair (a pagar), da mais antiga para a mais nova, com fornecedor, parcela e se está vencida.",
    inputSchema: { type: "object", additionalProperties: false, properties: {
      ate: { type: "string", description: "Só até esta data (AAAA-MM-DD)" },
      so_vencidas: { type: "boolean", description: "true para só as vencidas" },
      limite: { type: "integer", minimum: 1, maximum: LIMITE_MAX, default: 50 },
    } },
    executar: (ctx, a) => contas(ctx, "saida", a),
  },
  {
    name: "lancamentos",
    title: "Lançamentos",
    description: "Lista entradas e saídas de um período, com filtros por tipo, situação e texto. Período máximo de 366 dias.",
    inputSchema: { type: "object", additionalProperties: false, required: ["de", "ate"], properties: {
      de: { type: "string", description: "Data inicial (AAAA-MM-DD)" },
      ate: { type: "string", description: "Data final (AAAA-MM-DD)" },
      tipo: { type: "string", enum: ["entrada", "saida"] },
      situacao: { type: "string", enum: ["feito", "previsto"] },
      busca: { type: "string", description: "Texto na descrição ou no nome do contato" },
      limite: { type: "integer", minimum: 1, maximum: LIMITE_MAX, default: 100 },
    } },
    executar(ctx, a) {
      const de = data(a.de, "de") || falha("de é obrigatório"), ate = data(a.ate, "ate") || falha("ate é obrigatório");
      if (de > ate) falha("de precisa ser antes de ate");
      if (D.addDays(de, 366) < ate) falha("período máximo de 366 dias");
      const tipo = opcao(a.tipo, "tipo", ["entrada", "saida"]), sit = opcao(a.situacao, "situacao", ["feito", "previsto"]);
      const busca = D.norm(texto(a.busca)), limite = inteiro(a.limite, "limite", 1, LIMITE_MAX, 100);
      const lista = ctx.itens.filter(l => l.data >= de && l.data <= ate && (!tipo || l.tipo === tipo)
        && (!sit || (sit === "previsto") === (l.status === "previsto"))
        && (!busca || D.norm(`${l.desc || ""} ${(ctx.porId.get(l.contatoId) || {}).nome || ""}`).includes(busca)))
        .sort((x, y) => y.data.localeCompare(x.data));
      const ent = lista.filter(l => l.tipo === "entrada"), sai = lista.filter(l => l.tipo !== "entrada");
      return { de, ate, quantidade: lista.length, entradas: r2(D.soma(ent)), saidas: r2(D.soma(sai)),
        lancamentos: lista.slice(0, limite).map(l => saida(l, ctx)), ...(lista.length > limite ? { mostrando: limite } : {}) };
    },
  },
  {
    name: "resultado_do_mes",
    title: "Resultado do mês",
    description: "Lucro ou prejuízo de um mês: entradas por forma de recebimento, saídas por categoria, margem de contribuição e o que ainda está previsto.",
    inputSchema: { type: "object", additionalProperties: false, properties: {
      mes: { type: "string", description: "Mês no formato AAAA-MM (padrão: o mês atual)" },
    } },
    executar(ctx, a) {
      const mes = a.mes === undefined || a.mes === "" ? D.monthKey(ctx.hoje) : MES.test(String(a.mes)) ? String(a.mes) : falha("mes precisa ser AAAA-MM");
      const r = D.resumoMes(D.itensResultado(ctx.itens, ctx.cfg.imposto, ctx.hoje, ctx.cfg.saldoData), mes);
      const nomes = (obj, rot) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [rot[k] || k, r2(v)]));
      return { mes, entradas: r2(r.entradas), saidas: r2(r.saidas), resultado: r2(r.resultado), margem_de_contribuicao: r2(r.margem),
        entradas_por_forma: nomes(r.porForma, D.FORMAS), saidas_por_categoria: nomes(r.porCat, D.CATS),
        ainda_a_receber: r2(r.prevEntrada), ainda_a_pagar: r2(r.prevSaida) };
    },
  },
  {
    name: "projecao_de_caixa",
    title: "Projeção de caixa",
    description: "Como o saldo deve ficar nos próximos dias (saldo de hoje mais o que está lançado a receber, menos o que está lançado a pagar; imposto estimado e média de vendas só se ligados em Configurações), com o menor saldo e o primeiro dia negativo.",
    inputSchema: { type: "object", additionalProperties: false, properties: {
      dias: { type: "integer", minimum: 1, maximum: 180, default: 30 },
    } },
    executar(ctx, a) {
      const dias = inteiro(a.dias, "dias", 1, 180, 30), fim = D.addDays(ctx.hoje, dias);
      const { ser, a: an, estado } = situacaoCaixa(ctx, fim);
      const passo = dias > 62 ? 7 : 1;
      return { hoje: ctx.hoje, ate: fim, situacao: estado, saldo_hoje: ser[0].v, saldo_final: an.fim.v,
        menor_saldo: { data: an.min.d, saldo: an.min.v }, ...(an.primeiroNeg ? { fica_negativo_em: an.primeiroNeg.d } : {}),
        pontos: ser.filter((p, i) => i % passo === 0 || i === ser.length - 1).map(p => ({ data: p.d, saldo: p.v })),
        ...(passo > 1 ? { observacao: "pontos semanais" } : {}) };
    },
  },
  {
    name: "situacao_do_cliente",
    title: "Situação de um cliente ou fornecedor",
    description: "Procura um contato pelo telefone ou pelo nome e diz quanto ele deve (a receber), quanto está atrasado, quanto você deve a ele e as contas em aberto.",
    inputSchema: { type: "object", additionalProperties: false, properties: {
      telefone: { type: "string", description: "Telefone com DDD (com ou sem +55)" },
      nome: { type: "string", description: "Nome ou parte do nome" },
    } },
    executar(ctx, a) {
      const tel = soDigitos(a.telefone).replace(/^55(?=\d{10,11}$)/, ""), nome = D.norm(texto(a.nome, 80));
      if (tel.length < 8 && nome.length < 2) falha("informe telefone (com DDD) ou nome (pelo menos 2 letras)");
      const fim = s => s.slice(-8);
      const achados = [...ctx.porId.values()].filter(c => {
        const ct = soDigitos(c.tel).replace(/^55(?=\d{10,11}$)/, "");
        return (tel.length >= 8 && ct.length >= 8 && fim(ct) === fim(tel)) || (nome && D.norm(c.nome).includes(nome));
      }).slice(0, 10);
      const saldos = D.saldoContatos(ctx.itens, ctx.hoje);
      return { encontrados: achados.length, contatos: achados.map(c => {
        const s = saldos[c.id] || { receber: 0, pagar: 0, atrasado: 0, movimentado: 0, ultimo: "" };
        const abertos = ctx.itens.filter(l => l.contatoId === c.id && l.status === "previsto").sort((x, y) => x.data.localeCompare(y.data));
        return { nome: c.nome, tipo: c.tipo === "fornecedor" ? "fornecedor" : "cliente",
          a_receber: r2(s.receber), atrasado: r2(s.atrasado), a_pagar: r2(s.pagar),
          ja_movimentado: r2(s.movimentado), ultimo_movimento: s.ultimo || null,
          em_aberto: abertos.slice(0, 50).map(l => saida(l, ctx)) };
      }) };
    },
  },
];
const POR_NOME = new Map(FERRAMENTAS.map(f => [f.name, f]));

/* ---------- protocolo MCP (Streamable HTTP sem sessão: uma resposta JSON por pedido) ---------- */
const INSTRUCOES = "Alívio: sistema financeiro (fluxo de caixa) de uma empresa. Acesso somente de leitura. "
  + "Valores em reais (R$), datas AAAA-MM-DD no horário do Brasil. Comece por resumo_financeiro; "
  + "use situacao_do_cliente para saber se um cliente do CRM deve algo.";
const ok = (id, result) => ({ jsonrpc: "2.0", id, result });
const erro = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/* Trata uma mensagem JSON-RPC. carregar() busca os dados da conta só quando uma ferramenta precisa.
   Devolve a resposta, ou null para notificações (que não têm resposta). */
export async function tratarMensagem(msg, carregar, agora = new Date()) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return erro(msg && msg.id, -32600, "Pedido inválido");
  const notificacao = !("id" in msg);
  const { id, method } = msg, p = msg.params && typeof msg.params === "object" ? msg.params : {};
  if (notificacao) return null;
  switch (method) {
    case "initialize": {
      const pedido = String(p.protocolVersion || "");
      return ok(id, { protocolVersion: PROTOCOLOS.includes(pedido) ? pedido : PROTOCOLOS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "alivio", title: "Alívio (somente leitura)", version: VERSAO }, instructions: INSTRUCOES });
    }
    case "ping": return ok(id, {});
    case "tools/list":
      return ok(id, { tools: FERRAMENTAS.map(({ name, title, description, inputSchema }) =>
        ({ name, title, description, inputSchema, annotations: { readOnlyHint: true, openWorldHint: false } })) });
    case "tools/call": {
      const f = POR_NOME.get(p.name);
      if (!f) return erro(id, -32602, `Ferramenta desconhecida: ${p.name}`);
      const args = p.arguments && typeof p.arguments === "object" && !Array.isArray(p.arguments) ? p.arguments : {};
      try {
        const extras = Object.keys(args).filter(k => !(k in (f.inputSchema.properties || {})));
        if (extras.length) falha(`parâmetro desconhecido: ${extras.join(", ")}`);
        const hoje = hojeBrasil(agora);
        const resultado = f.executar(contexto(await carregar(), hoje), args);
        return ok(id, { content: [{ type: "text", text: JSON.stringify(resultado) }], structuredContent: resultado });
      } catch (e) {
        if (e instanceof ErroParametro) return ok(id, { content: [{ type: "text", text: "Parâmetro inválido: " + e.message }], isError: true });
        throw e;
      }
    }
    default:
      return erro(id, -32601, `Método não suportado: ${method}`);
  }
}

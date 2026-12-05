/* Assinatura do Ankorix: situação de cada conta e os números do painel admin.
   Preços iguais aos de supabase/functions/assinatura/regras.js (um teste confere).

   Conta nova escolhe o plano e cadastra o cartão no Mercado Pago antes de usar.
   Os 7 primeiros dias são grátis; a primeira cobrança é automática no 8º dia. */
const PLANOS_ANKORIX = {
  mensal: { nome: "Mensal", valor: 39.9, meses: 1 },
  anual: { nome: "Anual", valor: 399, meses: 12 },
};
const DIAS_TESTE = 7;
const NOME_PLANO = { teste: "Sem plano", mensal: "Mensal", anual: "Anual", cortesia: "Cortesia" };
const UM_DIA = 86400000;

/* Linha da tabela assinaturas -> { estado, dias que faltam, ate (ISO), cancelada }.
   estado: "sem_plano" (ainda não cadastrou o cartão), "teste" (7 dias grátis com cartão),
           "ativa" (pagando ou cortesia) ou "vencida" (cancelou ou o cartão falhou).
   Quem libera o uso é pago_ate: o cartão cadastrado cobre o teste até a primeira cobrança. */
function situacaoAssinatura(a, agora = new Date()) {
  if (!a) return { estado: "vencida", dias: 0, ate: null, cancelada: false };
  const ms = d => (d ? Date.parse(d) || 0 : 0), n = agora.getTime();
  const pago = ms(a.pago_ate), teste = ms(a.teste_ate);
  const faltam = ate => Math.max(1, Math.ceil((ate - n) / UM_DIA));
  const cancelada = a.status === "cancelada";
  if (pago > n) {
    if (teste > n && a.plano !== "cortesia" && a.status !== "teste") return { estado: "teste", dias: faltam(teste), ate: new Date(teste).toISOString(), cancelada };
    return { estado: "ativa", dias: faltam(pago), ate: new Date(pago).toISOString(), cancelada };
  }
  if (a.status === "teste" || !a.status) return { estado: "sem_plano", dias: 0, ate: null, cancelada: false };
  const fim = Math.max(pago, teste);
  return { estado: "vencida", dias: 0, ate: fim ? new Date(fim).toISOString() : null, cancelada };
}

/* Quanto o plano rende por mês (o anual dividido por 12). Cortesia e teste não contam. */
function receitaMensalPlano(plano) {
  const p = PLANOS_ANKORIX[plano];
  return p ? Math.round(p.valor / p.meses * 100) / 100 : 0;
}

/* Linhas do painel admin -> totais dos cartões do painel. A receita conta só quem já paga. */
function resumoAdmin(linhas, agora = new Date()) {
  const r = { total: 0, teste: 0, ativas: 0, vencidas: 0, semPlano: 0, receita: 0, novas30: 0, usaram7: 0, cortesia: 0 };
  const n = agora.getTime();
  for (const l of linhas || []) {
    r.total++;
    const s = situacaoAssinatura(l, agora);
    if (s.estado === "teste") r.teste++;
    else if (s.estado === "sem_plano") r.semPlano++;
    else if (s.estado === "vencida") r.vencidas++;
    else {
      r.ativas++;
      if (l.plano === "cortesia") r.cortesia++;
      else if (!s.cancelada) r.receita += receitaMensalPlano(l.plano);
    }
    if (n - (Date.parse(l.criado) || 0) < 30 * UM_DIA) r.novas30++;
    if (l.ultimo_uso && n - (Date.parse(l.ultimo_uso) || 0) < 7 * UM_DIA) r.usaram7++;
  }
  r.receita = Math.round(r.receita * 100) / 100;
  return r;
}

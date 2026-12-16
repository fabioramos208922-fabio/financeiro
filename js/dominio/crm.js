/* Recebimentos vindos do CRM: evita lançar duas vezes e dá baixa no que já estava previsto. */
const diasEntre = (a, b) => Math.abs((new Date(a) - new Date(b)) / 864e5);
const mesmoValor = (a, b) => Math.abs(a - b) < 0.009;

/* Transforma os recebimentos em linhas para conferência (o mesmo formato do extrato).
   contatos: para comparar o nome do cliente com o do lançamento previsto. */
function prepararCrm(recebimentos, itens, contatos) {
  const usados = new Set(), nomes = new Map((contatos || []).map(c => [c.id, norm(c.nome)]));
  const lancados = new Set(itens.map(l => l.crmId).filter(Boolean));
  return [...recebimentos].sort((a, b) => a.data.localeCompare(b.data)).map(p => {
    const r = { data: p.data, desc: p.desc, valor: p.valor, fitid: null }, cliente = norm(p.cliente || "");
    const dup = lancados.has(p.id);
    lancados.add(p.id);
    // previsto de outro cliente com o mesmo valor não pode receber a baixa
    const doCliente = itens.filter(l => !l.contatoId || !cliente || nomes.get(l.contatoId) === cliente);
    const prev = dup ? null : achaPrevisto(r, doCliente.filter(l => l.contatoId), usados) || achaPrevisto(r, doCliente, usados);
    // o mesmo dinheiro pode já ter entrado pelo extrato ou à mão: vem desmarcado para a pessoa decidir
    const igual = dup || prev ? null : itens.find(l => l.tipo === "entrada" && l.status === "realizado" && !l.crmId
      && !usados.has(l.id) && mesmoValor(l.valor, p.valor) && diasEntre(l.data, p.data) <= 3);
    if (prev || igual) usados.add((prev || igual).id);
    return {
      ...r, crmId: p.id, cliente: p.cliente || "", tipo: "entrada", v: prev ? prev.forma : p.forma,
      origemCls: prev ? "previsto" : "crm", revisar: false, incluir: !dup && !igual, dup, repetido: !!igual,
      investimento: false, prev: prev ? prev.id : null, prevDesc: prev ? prev.desc : null,
    };
  });
}

/* Linha do extrato cujo dinheiro já foi lançado a partir do CRM. */
function achaDoCrm(row, itens, usados) {
  return itens.find(l => l.crmId && l.status === "realizado" && !usados.has(l.id)
    && mesmoValor(signed(l), row.valor) && diasEntre(l.data, row.data) <= 3) || null;
}

/* Testes das regras de negócio. Rodar com: node testes/testes.js */
const fs = require("fs"), path = require("path"), vm = require("vm"), test = require("node:test"), assert = require("node:assert");
const pasta = path.join(__dirname, "..", "js", "dominio");
const codigo = ["constantes", "datas", "valores", "calculos", "leitura-extrato", "classificacao", "crm", "demo", "personalizadas", "gestao", "planilha"]
  .map(n => fs.readFileSync(path.join(pasta, n + ".js"), "utf8")).join("\n");
const d = vm.runInThisContext(`(function(){${codigo}
return {prepararCrm,achaDoCrm,itensResultado,limiteMei,impostoEstimado,faturamentoMes,padraoImportacao,ehInvestimento,serie,ritmoCaixa,mediaVendas,atrasadosReceber,resumoItens,parseBR,parseDateAny,addMonths,parseOFX,parseCSV,classify,ruleKey,serie,analisa,resumoMes,saldoRealizado,inicioDoSaldo,movimentosFuturos,jaImportado,achaPrevisto,mediaEntradasDia,gerarDemo,saldoContatos,telefoneWhats,dividirParcelas,gerarRepeticoes,planoParcelas,dividirBaixa,andamentoMetas,pontoEquilibrio,diasDeFolego,resumoAno,montarCSV,lerBackup,enriquecerDemo,planilhaAno,crc32,dataExcel,colunaExcel,FORMAS,CATS,aplicarPersonalizadas};})()`);
const eq = assert.deepStrictEqual;

test("valores brasileiros", () => {
  for (const [t, v] of [["1.234,56", 1234.56], ["-R$ 10", -10], ["(50,00)", -50], ["10,00-", -10], ["10,00 D", -10], ["10,00 C", 10], ["-10,00 D", -10], ["1.234", 1234], ["12.50", 12.5], ["1,234.56", 1234.56]]) eq(d.parseBR(t), v, t);
  assert(isNaN(d.parseBR("abc")));
});
test("datas", () => {
  eq(d.parseDateAny("31/01/26"), "2026-01-31");
  eq(d.parseDateAny("20260131120000"), "2026-01-31");
  eq(d.parseDateAny("99/99/2026"), null);
  eq(d.addMonths("2026-01-31", 1), "2026-02-28");
});
test("CSV com 'Data Lançamento' usa a coluna de descrição certa", () => {
  eq(d.parseCSV("Extrato\nData Lançamento;Histórico;Valor;Saldo\n01/02/2026;Pix recebido;10,50;99").rows,
    [{ data: "2026-02-01", desc: "Pix recebido", valor: 10.5, fitid: null }]);
});
test("CSV com vírgula, aspas e débito/crédito", () => {
  eq(d.parseCSV('Data,Valor,Identificador,Descrição\n01/02/2026,-12.50,x,"A, B"').rows[0].desc, "A, B");
  eq(d.parseCSV("Data;Descrição;Crédito;Débito\n01/02/2026;x;;5,00").rows[0].valor, -5);
  eq(d.parseCSV("Data;Descrição;Valor;Tipo\n01/02/2026;x;5,00;D").rows[0].valor, -5);
  eq(d.parseCSV("01/02/2026;loja;-7,00").rows[0].valor, -7);
  assert(d.parseCSV("nada aqui").erro);
});
test("OFX", () => {
  eq(d.parseOFX("<STMTTRN><DTPOSTED>20260201<TRNAMT>-1.234,56<FITID>a<MEMO>A &amp; B</STMTTRN>"),
    [{ data: "2026-02-01", desc: "A & B", valor: -1234.56, fitid: "a" }]);
  eq(d.parseOFX("<STMTTRN><DTPOSTED>20260201<TRNAMT>12.500<MEMO>x</STMTTRN>")[0].valor, 12.5);
});
test("classificação não confunde palavras parecidas", () => {
  eq(d.classify("PIX ENVIADO ANA MORAES", -5).v, null);
  eq(d.classify("IMPOSTO MUNICIPAL", -5).v, "imposto");
  eq(d.classify("AUTO POSTO SOL", -5).v, "variavel");
  eq(d.classify("TARIFA PACOTE", -5).v, "financeira");
  eq(d.classify("STONE DEBITO", 5).v, "debito");
  eq(d.classify("CIELO VENDAS", 5).v, "credito");
});
test("regra aprendida casa com a própria descrição e a mais específica vence", () => {
  const desc = "Pix João e Silva 123";
  const k = d.ruleKey(desc);
  eq(d.classify(desc, -5, [{ k: "PIX", tipo: "saida", v: "fixa" }, { k, tipo: "saida", v: "retirada" }]).v, "retirada");
});
test("saldo e projeção", () => {
  const cfg = { saldoInicial: 100, saldoData: "2026-02-01" };
  const it = [
    { tipo: "entrada", status: "realizado", data: "2026-01-31", valor: 999 },
    { tipo: "entrada", status: "realizado", data: "2026-02-02", valor: 50 },
    { tipo: "saida", status: "previsto", data: "2026-02-01", valor: 30 },
    { tipo: "entrada", status: "realizado", data: "2026-02-04", valor: 7 },
    { tipo: "saida", status: "previsto", data: "2026-02-05", valor: 200 },
  ];
  const s = d.serie(it, cfg, "2026-02-03", "2026-02-01", "2026-02-05", null);
  eq(s.map(p => p.v), [100, 150, 120, 127, -73]);
  eq(s.map(p => [p.e, p.s]), [[0, 0], [50, 0], [0, 30], [7, 0], [0, 200]]);
  eq(d.analisa(s).primeiroNeg.d, "2026-02-05");
  eq(d.mediaEntradasDia(it, "2026-02-03"), 25);
});
test("duplicados e baixa", () => {
  const it = [{ id: 1, origem: "extrato", tipo: "saida", valor: 5, data: "2026-02-01", fitid: "a", desc: "x" }];
  assert(d.jaImportado({ data: "2026-02-01", valor: -5, fitid: "a", desc: "x" }, it));
  assert(!d.jaImportado({ data: "2026-03-01", valor: -9, fitid: "a", desc: "y" }, it));
  const p = [{ id: 2, status: "previsto", tipo: "saida", valor: 5, data: "2026-02-04" }];
  eq(d.achaPrevisto({ data: "2026-02-01", valor: -5 }, p, new Set()).id, 2);
  eq(d.achaPrevisto({ data: "2026-03-01", valor: -5 }, p, new Set()), null);
});
test("demonstração gera dados válidos", () => {
  for (const l of d.gerarDemo("2026-11-24").itens) assert(l.valor > 0 && d.parseDateAny(l.data) === l.data);
});

test("contatos: em aberto, atraso e telefone", () => {
  const s = d.saldoContatos([
    { contatoId: "a", tipo: "entrada", status: "previsto", data: "2026-01-01", valor: 10 },
    { contatoId: "a", tipo: "entrada", status: "previsto", data: "2026-03-01", valor: 5 },
    { contatoId: "a", tipo: "saida", status: "previsto", data: "2026-03-01", valor: 7 },
    { tipo: "entrada", status: "previsto", data: "2026-01-01", valor: 99 }], "2026-02-01");
  eq([s.a.receber, s.a.atrasado, s.a.pagar, Object.keys(s).length], [15, 10, 7, 1]);
  eq(d.telefoneWhats("(75) 99999-0000"), "5575999990000");
  eq(d.telefoneWhats("+55 75 99999-0000"), "5575999990000");
  eq(d.telefoneWhats("123"), "");
});
test("parcelas não perdem centavos e repetições respeitam o calendário", () => {
  eq(d.dividirParcelas(100, 3), [33.34, 33.33, 33.33]);
  eq(d.gerarRepeticoes("m3", "2026-01-31", 5).map(x => x.data), ["2026-01-31", "2026-02-28", "2026-03-31"]);
  eq(d.gerarRepeticoes("s4", "2026-01-31", 5)[1], { data: "2026-02-07", valor: 5, parcela: undefined });
  eq(d.gerarRepeticoes("p3", "2026-01-10", 100)[2].parcela, "3/3");
  eq(d.gerarRepeticoes("1", "2026-01-10", 100).length, 1);
  // parcelamento completo
  let pc = d.planoParcelas({ valor: 1000, modo: "total", n: 10, data: "2026-01-31", primeira: "2026-01-31", intervalo: "m" });
  eq(pc.lista.length, 10); eq(pc.total, 1000); eq(pc.juros, 0); eq(pc.lista[1].data, "2026-02-28"); eq(pc.lista[9].parcela, "10/10");
  pc = d.planoParcelas({ valor: 1000, modo: "total", n: 3, entrada: 100, data: "2026-01-10", primeira: "2026-02-10", intervalo: "m" });
  eq(pc.lista.map(x => [x.data, x.valor, x.parcela]), [["2026-01-10", 100, "entrada"], ["2026-02-10", 300, "1/3"], ["2026-03-10", 300, "2/3"], ["2026-04-10", 300, "3/3"]]);
  pc = d.planoParcelas({ valor: 1000, modo: "total", n: 12, juros: 2, data: "2026-01-10", primeira: "2026-01-10", intervalo: "m" });
  eq(pc.parcela, 94.56); eq(pc.total, 1134.72); eq(pc.juros, 134.72);
  pc = d.planoParcelas({ valor: 50, modo: "parcela", n: 4, entrada: 20, data: "2026-01-10", primeira: "2026-01-17", intervalo: "s" });
  eq(pc.total, 220); eq(pc.lista[4].data, "2026-02-07");
  eq(d.planoParcelas({ valor: 100, modo: "total", n: 2, data: "2026-01-10", primeira: "2026-01-10", intervalo: "q" }).lista[1].data, "2026-01-25");
  assert(d.planoParcelas({ valor: 100, modo: "total", n: 2, entrada: 100, data: "2026-01-10" }).erro);
  assert(d.planoParcelas({ valor: 100, n: 0, data: "2026-01-10" }).erro);
  assert(d.planoParcelas({ valor: 100, n: 121, data: "2026-01-10" }).erro);
});
test("baixa parcial mantém o total", () => {
  const { feito, resto } = d.dividirBaixa({ id: "x", valor: 100.1, status: "previsto", data: "2026-01-01" }, 30.05, "2026-02-01", "n");
  eq([feito.id, feito.valor, feito.status, resto.id, resto.valor, resto.status], ["n", 30.05, "realizado", "x", 70.05, "previsto"]);
});
test("metas, equilíbrio e fôlego", () => {
  const it = [
    { tipo: "entrada", status: "realizado", data: "2026-02-02", valor: 1000, forma: "pix" },
    { tipo: "saida", status: "realizado", data: "2026-02-03", valor: 500, cat: "fornecedor" },
    { tipo: "saida", status: "realizado", data: "2026-02-03", valor: 200, cat: "fixa" },
    { tipo: "saida", status: "previsto", data: "2026-02-20", valor: 100, cat: "fornecedor" }];
  const a = d.andamentoMetas(it, { faturamento: 2000, orcamento: { fornecedor: 550, fixa: 100 } }, "2026-02-14");
  eq(a.ritmo, 2000);
  eq([a.r.resultado, a.aReceber, a.aPagar, a.fecha], [300, 0, 100, 200]);
  const neg = d.andamentoMetas([
    { tipo: "entrada", status: "realizado", data: "2026-12-05", valor: 225.49 }, { tipo: "saida", status: "realizado", data: "2026-12-06", valor: 940.2 },
    { tipo: "entrada", status: "previsto", data: "2026-12-01", valor: 999 },   // vencido: pode não entrar
    { tipo: "entrada", status: "previsto", data: "2026-12-20", valor: 100 }, { tipo: "saida", status: "previsto", data: "2026-11-30", valor: 50 },
    { tipo: "saida", status: "previsto", data: "2027-01-02", valor: 999 }], {}, "2026-12-09");
  eq([neg.r.resultado, neg.fecha], [-714.71, -664.71]);
  eq(a.faltaPorDia, 1000 / 15);
  eq(a.orcamento.map(o => [o.k, o.estado]), [["fixa", "bad"], ["fornecedor", "warn"]]);
  eq(d.pontoEquilibrio(a.r), 400);
  eq(d.diasDeFolego(it, 350, "2026-02-13"), 5);
  eq(d.diasDeFolego([], 350, "2026-02-13"), null);
  const ano = d.resumoAno(it, "2026");
  eq([ano.total.entradas, ano.total.resultado, ano.meses[1].fixas], [1000, 300, 200]);
});
test("backup: ida e volta, e recusa de arquivo ruim", () => {
  const item = { id: "1", tipo: "entrada", status: "realizado", data: "2026-01-05", valor: 10, desc: "x", origem: "manual", criado: 1, forma: "pix" };
  const arq = JSON.stringify({ app: "caixacerto", cfg: { nome: "N", saldoInicial: 5, saldoData: "2026-01-01", contatos: [{ id: "c", nome: "Z" }] }, months: { errado: [item, item, { id: "2", valor: "<b>" }] } });
  const b = d.lerBackup(arq);
  eq(b.months, { "2026-01": [item] });
  eq([b.total, b.ignorados, b.cfg.contatos[0].nome], [1, 2, "Z"]);
  assert.throws(() => d.lerBackup("oi"));
  assert.throws(() => d.lerBackup("{}"));
});
test("CSV escapa texto", () => eq(d.montarCSV([["a;b", 1.5, 'c"d']]), '"a;b";1,50;"c""d"'));

test("formas e categorias escritas", () => {
  const p = [{ id: "p_a1", tipo: "entrada", nome: "Vale <b>" }, { id: "p_b2", tipo: "saida", nome: "Marketing" }, { id: "dinheiro", tipo: "entrada", nome: "Troca" }];
  d.aplicarPersonalizadas(p);
  eq([d.FORMAS.p_a1, d.CATS.p_b2, d.FORMAS.dinheiro], ["Vale b", "Marketing", "Dinheiro"]);
  d.aplicarPersonalizadas([]);
  eq([d.FORMAS.p_a1, d.CATS.p_b2], [undefined, undefined]);
  const it = [{ id: "1", tipo: "saida", status: "realizado", data: "2026-01-05", valor: 10, cat: "p_b2" }];
  eq(d.resumoAno(it, "2026").total.fixas, 10);
  const b = d.lerBackup(JSON.stringify({ app: "caixacerto", cfg: { saldoData: "2026-01-01", personalizadas: p }, months: { a: it } }));
  eq([b.months["2026-01"][0].cat, b.cfg.personalizadas.length], ["p_b2", 2]);
});

test("planilha Excel: ZIP íntegro, textos escapados e fórmulas", () => {
  eq(d.crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  eq([d.dataExcel("2026-01-01"), d.colunaExcel(0), d.colunaExcel(27)], [46023, "A", "AB"]);
  const mes = { nome: "Janeiro", entradas: 10, variaveis: 2, margem: 8, fixas: 3, retirada: 1, resultado: 4 };
  const z = Buffer.from(d.planilhaAno({ nome: "A & <B>", ano: "2026", meses: [mes], porCategoria: [], lancamentos: [["2026-01-05", "=1+1", "", "Entrada", "Pix", "Feito", 10]] }));
  const t = z.toString("utf8");
  eq(z.readUInt32LE(0), 0x04034b50);
  eq(z.readUInt16LE(z.length - 12), 8);
  assert(t.includes("A &amp; &lt;B&gt; · 2026") && t.includes("<f>D5-E5-F5</f><v>4</v>"));
  assert(t.includes('t="inlineStr"><is><t xml:space="preserve">=1+1'), "texto nunca vira fórmula");
});
test("index.html está com as versões dos arquivos em dia", () => {
  const { versionar, pagina } = require("./versionar.js"), html = fs.readFileSync(pagina, "utf8");
  eq(versionar(html), html, "rode: node testes/versionar.js");
});

test("resumo do período soma igual ao resumo do ano", () => {
  const it = d.gerarDemo("2026-11-24").itens, ano = d.resumoAno(it, "2026").total, r = d.resumoItens(it.filter(l => l.data.startsWith("2026")));
  eq([arred2(r.entradas), arred2(r.saidas), arred2(r.resultado)], [ano.entradas, ano.saidas, ano.resultado]);
  function arred2(v) { return Math.round(v * 100) / 100; }
});

test("cobrança automática: quem recebe hoje e o texto", async () => {
  const r = await import(require("url").pathToFileURL(path.join(__dirname, "..", "supabase", "functions", "cobranca-whatsapp", "regras.js")).href);
  const hoje = "2026-12-10";
  const contatos = [
    { id: "a", nome: "Ana", tel: "(75) 99999-0000" },
    { id: "b", nome: "Bia", tel: "75 98888-1111" },
    { id: "c", nome: "Caio", tel: "" },                                   // sem telefone
    { id: "d", nome: "Davi", tel: "75 97777-2222", semCobranca: true },   // pediu para não receber
    { id: "e", nome: "Eva", tel: "75 96666-3333" },
  ];
  const it = (contatoId, data, valor, extra = {}) => ({ id: contatoId + data, contatoId, data, valor, tipo: "entrada", status: "previsto", desc: "Fiado", ...extra });
  const itens = [
    it("a", "2026-12-12", 50),           // 2 dias antes
    it("a", "2027-01-12", 50),           // longe: não entra na mensagem
    it("b", "2026-12-04", 30.1),         // 6 dias de atraso (a cada 3: sim)
    it("b", "2026-12-10", 20.2),         // vence hoje
    it("c", "2026-12-10", 10),
    it("d", "2026-12-10", 10),
    it("e", "2026-12-05", 10),           // 5 dias de atraso (a cada 3: não)
    it("e", "2026-12-10", 99, { status: "realizado" }),
    it("e", "2026-12-12", 99, { tipo: "saida" }),
  ];
  const cfg = { ligado: true, diasAntes: 2, noDia: true, atraso: 3, pix: "loja@pix.com" };
  const lista = r.escolherCobrancas(itens, contatos, cfg, hoje);
  eq(lista.map(c => [c.contato.nome, c.motivo, c.total, c.abertos.length, c.tel]),
    [["Ana", "antes", 50, 1, "5575999990000"], ["Bia", "atrasado", 50.3, 2, "5575988881111"]]);
  eq(r.escolherCobrancas(itens, contatos, { ...cfg, ligado: false }, hoje), []);
  eq(r.escolherCobrancas(itens, contatos, { ...cfg, atraso: 0 }, hoje).map(c => [c.contato.nome, c.motivo]), [["Ana", "antes"], ["Bia", "hoje"]]);
  // atrasado há mais de 30 dias para de receber
  eq(r.escolherCobrancas([it("b", "2026-11-01", 5)], contatos, { ...cfg, atraso: 1 }, hoje), []);

  const txt = r.textoCobranca(lista[1], "Mercadinho", cfg, hoje);
  assert(txt.startsWith("Olá, Bia! Passando para lembrar do valor em aberto com Mercadinho, que já venceu:"), txt);
  // padrão: 3 dias antes, com a data e o prazo
  const ana = r.escolherCobrancas([it("a", "2026-12-13", 50)], contatos, { ligado: true }, hoje);
  eq(ana.map(c => [c.motivo, c.faltam, c.vence]), [["antes", 3, "2026-12-13"]]);
  assert(r.textoCobranca(ana[0], "Mercadinho", {}, hoje).startsWith("Olá, Ana! Passando para avisar que o seu pagamento com Mercadinho vence daqui a 3 dias, no dia 13/12. Você tem até essa data para pagar:\n• Fiado: R$ 50,00 (vence em 13/12)"));
  const amanha = r.escolherCobrancas([it("a", "2026-12-11", 50)], contatos, { ligado: true, diasAntes: 1 }, hoje)[0];
  assert(r.textoCobranca(amanha, "Mercadinho", {}, hoje).includes("vence amanhã, no dia 11/12"));
  assert(txt.includes("• Fiado: R$ 30,10 (venceu em 04/12)") && txt.includes("• Fiado: R$ 20,20 (vence hoje)"), txt);
  assert(txt.includes("Total: R$ 50,30.") && txt.includes("Pix: loja@pix.com"), txt);
  const partes = r.partesModelo(lista[1], "Mercadinho", cfg, hoje);
  eq(partes.length, 5);
  assert(partes.every(p => !/[\n\t]/.test(p)));
  eq(r.hojeBrasil(new Date("2026-12-10T02:00:00Z")), "2026-12-09");      // 23h em Brasília ainda é dia 9
});

test("projeção: atrasados a receber ficam fora, a pagar vencido conta hoje", () => {
  const cfg = { saldoInicial: 1000, saldoData: "2026-11-01" }, hoje = "2026-12-03";
  const itens = [
    { tipo: "entrada", status: "previsto", valor: 500, data: "2026-11-20" },   // cliente atrasado
    { tipo: "saida", status: "previsto", valor: 200, data: "2026-11-25" },     // conta vencida, ainda devo
    { tipo: "entrada", status: "previsto", valor: 300, data: "2026-12-05" },   // a receber no prazo
  ];
  const s = d.serie(itens, cfg, hoje, hoje, "2026-12-06", null);
  eq(s.map(p => p.v), [800, 800, 1100, 1100]);
  eq(d.atrasadosReceber(itens, hoje).length, 1);
});

test("projeção só com lançamentos: saldo hoje + a receber − a pagar", () => {
  const hoje = "2026-12-09", fim = "2027-01-08";
  for (const cfg of [{ saldoInicial: 100, saldoData: "2026-12-01" }, { saldoInicial: -50, saldoData: "2026-12-01", projVendas: true }]) {
    const itens = [
      { tipo: "entrada", status: "realizado", valor: 900, forma: "pix", data: "2026-12-05" },   // venda passada não se repete
      { tipo: "entrada", status: "previsto", valor: 400, data: "2026-12-20" },
      { tipo: "saida", status: "previsto", valor: 1500, data: "2026-12-22" },
      { tipo: "entrada", status: "previsto", valor: 999, data: "2027-03-01" },                  // depois do período
    ];
    const s = d.serie(itens, cfg, hoje, hoje, fim, null), v = dia => s.find(p => p.d === dia).v, base = cfg.saldoInicial + 900;
    eq([v(hoje), v("2026-12-19"), v("2026-12-20"), v("2026-12-22"), v(fim)], [base, base, base + 400, base - 1100, base - 1100]);
    const mov = d.movimentosFuturos(itens, cfg, hoje).filter(m => m.d <= fim);
    eq(mov.reduce((t, m) => t + (m.l.tipo === "entrada" ? m.l.valor : -m.l.valor), base), s[s.length - 1].v);
    // começar o gráfico antes de hoje não muda a previsão
    eq(d.serie(itens, cfg, hoje, "2026-12-03", fim, null).slice(6), s);
  }
});

test("projeção estima os próximos dias pelo ritmo do mês", () => {
  const hoje = "2026-12-10", fim = "2026-12-31", cfg = { saldoInicial: 1536.44, saldoData: "2026-12-01" };
  const base = [
    { tipo: "entrada", status: "realizado", valor: 225.49, data: "2026-12-06" },
    { tipo: "saida", status: "realizado", valor: 940.2, data: "2026-12-01", cat: "variavel" },
  ];
  const fimDe = (its, f = fim, h = hoje) => { const s = d.serie(its, cfg, h, h, f, d.ritmoCaixa(its, h)); return s[s.length - 1].v; };
  const r = d.ritmoCaixa(base, hoje);
  eq([r.dias, r.de, r.ate], [9, "2026-12-01", "2026-12-09"]);
  const esperado = Math.round((821.73 + (225.49 - 940.2) / 9 * 21) * 100) / 100;
  eq(fimDe(base), esperado);
  // conta fixa já paga no mês não se repete nele, mas volta no mês seguinte
  const comFixa = base.concat({ tipo: "saida", status: "realizado", valor: 300, data: "2026-12-05", cat: "fixa" });
  eq(fimDe(comFixa), Math.round((esperado - 300) * 100) / 100);
  assert(fimDe(comFixa, "2027-01-31") < fimDe(base, "2027-01-31") - 590, "fixa volta em janeiro");
  // o que já está lançado faz parte do ritmo: não soma em dobro; se passar do ritmo, vale o lançado
  const pagar = v => base.concat({ tipo: "saida", status: "previsto", valor: v, data: "2026-12-20", cat: "variavel" });
  eq(fimDe(pagar(500)), esperado);
  eq(fimDe(pagar(5000)), Math.round((821.73 + 225.49 / 9 * 21 - 5000) * 100) / 100);
  // a conta fixa a pagar soma à parte
  eq(fimDe(base.concat({ tipo: "saida", status: "previsto", valor: 200, data: "2026-12-20", cat: "fixa" })), Math.round((esperado - 200) * 100) / 100);
  // o mesmo dia dá o mesmo valor em qualquer período escolhido
  const longo = d.serie(base, cfg, hoje, hoje, "2027-02-08", r);
  eq(longo.find(p => p.d === fim).v, esperado);
  // pouco histórico ou nada lançado: não estima
  eq(d.ritmoCaixa([], hoje), null);
  eq(d.ritmoCaixa([{ tipo: "saida", status: "realizado", valor: 500, data: "2026-12-08" }], hoje), null);
  // começo do mês usa os últimos 7 dias
  eq(d.ritmoCaixa([{ tipo: "entrada", status: "realizado", valor: 700, data: "2026-11-28" }, { tipo: "entrada", status: "realizado", valor: 1, data: "2026-11-01" }], "2026-12-02").e, 100);
});

test("saldo nunca informado conta desde o lançamento mais antigo", () => {
  const hoje = "2026-12-09", itens = [
    { tipo: "entrada", status: "realizado", valor: 225.49, data: "2026-12-06" },
    { tipo: "saida", status: "realizado", valor: 940.2, data: "2026-12-03" },
    { tipo: "saida", status: "previsto", valor: 10, data: "2026-11-01" },   // previsto não puxa a data
  ];
  const auto = { saldoInicial: 0, saldoData: hoje };
  eq(d.inicioDoSaldo(itens, auto), "2026-12-03");
  eq(d.saldoRealizado(itens, { ...auto, saldoData: d.inicioDoSaldo(itens, auto) }, hoje), -714.71);
  eq(d.inicioDoSaldo(itens, { ...auto, saldoDefinido: true }), hoje);   // zero informado pela pessoa vale
  eq(d.inicioDoSaldo(itens, { ...auto, saldoInicial: 500 }), hoje);
  eq(d.inicioDoSaldo([], auto), hoje);
});

test("média de vendas: semanas reais e sem recebimento de fiado", () => {
  const hoje = "2026-12-03", it = [];
  for (let i = 1; i <= 7; i++) it.push({ tipo: "entrada", status: "realizado", valor: 700, forma: "pix", data: d.addMonths("2026-11-26", 0).slice(0, 8) + String(25 + i).padStart(2, "0") });
  // dias 26/11 a 02/12: monta as datas certas
  it.forEach((l, i) => { l.data = new Date(Date.UTC(2026, 10, 26 + i)).toISOString().slice(0, 10); });
  eq(d.mediaVendas(it, hoje), [700, 700, 700, 700, 700, 700, 700]);
  // fiado recebido em Pix (com cliente ou baixa de previsto) não entra
  it.push({ tipo: "entrada", status: "realizado", valor: 900, forma: "pix", data: "2026-12-01", contatoId: "x" });
  it.push({ tipo: "entrada", status: "realizado", valor: 900, forma: "dinheiro", data: "2026-12-02", baixa: true });
  eq(d.mediaVendas(it, hoje), [700, 700, 700, 700, 700, 700, 700]);
  // só 2 dias de histórico: os dias da semana que ainda não aconteceram usam a média geral
  const curto = [{ tipo: "entrada", status: "realizado", valor: 100, forma: "pix", data: "2026-12-01" },
                 { tipo: "entrada", status: "realizado", valor: 300, forma: "pix", data: "2026-12-02" }];
  const m = d.mediaVendas(curto, hoje);
  eq([m[2], m[3], m[0]], [100, 300, 200]);   // ter, qua, e domingo = média geral
  eq(d.mediaVendas([], hoje), [0, 0, 0, 0, 0, 0, 0]);
});

test("extrato com Histórico e Descrição: guarda quem pagou e separa investimento", () => {
  const csv = "Extrato Conta Corrente \nConta ;123\nSaldo ;0,90\n\nData Lançamento;Histórico;Descrição;Valor;Saldo\n"
    + "02/12/2026;Pix recebido;Ana Souza;20,00;0,90\n02/12/2026;Pix enviado ;Bruno Lima;-10,00;-19,10\n"
    + "02/12/2026;Resgate;Cdb Porq Obj Banco X S A;43,52;-9,10\n01/12/2026;Aplicação;Cdb Porquinho Banco X;-1.150,00;175,83\n"
    + "29/11/2026;Pix recebido;Carla;1.000,00;1.330,83";
  const r = d.parseCSV(csv);
  eq(r.rows.map(l => [l.data, l.desc, l.valor]), [
    ["2026-12-02", "Pix recebido · Ana Souza", 20], ["2026-12-02", "Pix enviado · Bruno Lima", -10],
    ["2026-12-02", "Resgate · Cdb Porq Obj Banco X S A", 43.52], ["2026-12-01", "Aplicação · Cdb Porquinho Banco X", -1150],
    ["2026-11-29", "Pix recebido · Carla", 1000]]);
  eq(r.rows.map(l => d.ehInvestimento(l.desc)), [false, false, true, true, false]);
  eq(["Rendimento poupança", "Pix recebido João Resgate", "Mercado Aplicado"].map(d.ehInvestimento), [true, true, false]);
  // linha importada antes (só "Pix recebido") não é importada de novo
  const antigo = [{ origem: "extrato", tipo: "entrada", valor: 20, data: "2026-12-02", extratoDesc: "Pix recebido" }];
  assert(d.jaImportado(r.rows[0], antigo));
  assert(!d.jaImportado(r.rows[4], antigo));
});

test("importação sem pista usa o sinal: + entrada, − saída", () => {
  eq(d.padraoImportacao("Pix enviado · Bruno", -10), "variavel");
  eq(d.padraoImportacao("Compra no débito", -4), "variavel");
  eq(d.padraoImportacao("Pix recebido · Ana", 20), "pix");
  eq(d.padraoImportacao("Crédito diverso", 5), "outra");
});

test("DAS estimado do Simples: mês passado e mês atual", () => {
  const hoje = "2026-12-10", conf = { ligado: true, aliquota: 6, dia: 20 };
  const e = (data, valor, forma = "pix", status = "realizado") => ({ tipo: "entrada", status, valor, data, forma });
  const itens = [
    e("2026-11-05", 10000), e("2026-11-20", 5000, "credito"), e("2026-11-21", 999, "outra"),   // outra não conta
    e("2026-12-02", 3000), e("2026-12-15", 1000, "credito", "previsto"), e("2026-12-01", 500, "pix", "previsto"), // atrasado não conta
  ];
  const r = d.impostoEstimado(itens, conf, hoje, null);
  eq(r.map(x => [x.mesRef, x.data, x.valor, x.cat, x.status]), [
    ["2026-11", "2026-12-20", 900, "imposto", "previsto"],     // 15.000 × 6%
    ["2026-12", "2027-01-20", 240, "imposto", "previsto"],     // (3.000 + 1.000) × 6%
  ]);
  // média de vendas entra nos dias que faltam do mês atual (11 a 31 = 21 dias)
  eq(d.faturamentoMes(itens, "2026-12", hoje, [100, 100, 100, 100, 100, 100, 100]).previsto, 1000 + 2100);
  // DAS de verdade lançado (ou importado do extrato) tira o estimado daquele vencimento
  const pago = itens.concat({ tipo: "saida", status: "realizado", cat: "imposto", valor: 880, data: "2026-12-18", desc: "Pagamento DAS" });
  eq(d.impostoEstimado(pago, conf, hoje, null).map(x => x.mesRef), ["2026-12"]);
  // depois do vencimento, o do mês passado sai
  eq(d.impostoEstimado(itens, conf, "2026-12-21", null).map(x => x.mesRef), ["2026-12"]);
  eq(d.impostoEstimado(itens, { ...conf, ligado: false }, hoje, null), []);
});

test("imposto entra no lucro do mês da venda (Simples e MEI)", () => {
  const hoje = "2026-12-10", simples = { ligado: true, regime: "simples", aliquota: 6, dia: 20 };
  const e = (data, valor) => ({ tipo: "entrada", status: "realizado", valor, data, forma: "pix" });
  const das = (data, valor) => ({ tipo: "saida", status: "realizado", cat: "imposto", valor, data, desc: "Pagamento DAS" });
  const itens = [e("2026-10-10", 10000), e("2026-11-10", 20000), das("2026-11-20", 610), e("2026-12-05", 5000)];
  const ir = d.itensResultado(itens, simples, hoje, "2026-10-01");
  // DAS pago em 20/11 é de outubro; novembro e dezembro ganham o estimado (6% do que entrou)
  eq(["2026-10", "2026-11", "2026-12"].map(mk => d.resumoMes(ir, mk).porCat.imposto), [610, 1200, 300]);
  eq(d.resumoMes(ir, "2026-11").resultado, 20000 - 1200);
  // desligado: nada muda
  eq(d.itensResultado(itens, { ...simples, ligado: false }, hoje), itens);
  // MEI: valor fixo em todo mês com movimento, mesmo sem venda alta
  const mei = { ligado: true, regime: "mei", valorMei: 80, dia: 20, limiteMei: 81000 };
  eq(["2026-11", "2026-12"].map(mk => d.resumoMes(d.itensResultado(itens, mei, hoje, "2026-11-01"), mk).porCat.imposto), [80, 80]);
  eq(d.impostoEstimado(itens, mei, hoje, null).map(x => [x.mesRef, x.valor, x.data]), [["2026-11", 80, "2026-12-20"], ["2026-12", 80, "2027-01-20"]]);
  const lim = d.limiteMei(itens, mei, hoje);
  eq([lim.fat, lim.limite, Math.round(lim.pct * 100)], [35000, 81000, 43]);
});

test("assinatura: situação, receita e regras do Mercado Pago", async () => {
  const pasta2 = path.join(__dirname, "..", "js", "dominio");
  const a = vm.runInThisContext(`(function(){${fs.readFileSync(path.join(pasta2, "assinatura.js"), "utf8")}
return {venceLogo,contaParada,cadastrosPorMes,situacaoAssinatura,resumoAdmin,receitaMensalPlano,PLANOS_ANKORIX};})()`);
  const agora = new Date("2026-12-04T12:00:00Z");
  // conta nova sem cartão: ainda não usa (escolhe o plano primeiro)
  eq(a.situacaoAssinatura({ status: "teste", plano: "mensal", teste_ate: "2026-12-09T12:00:00Z" }, agora).estado, "sem_plano");
  // cartão cadastrado: 7 dias grátis até a primeira cobrança
  const t7 = { status: "ativa", plano: "mensal", teste_ate: "2026-12-09T12:00:00Z", pago_ate: "2026-12-12T12:00:00Z" };
  eq([a.situacaoAssinatura(t7, agora).estado, a.situacaoAssinatura(t7, agora).dias], ["teste", 5]);
  eq(a.situacaoAssinatura({ ...t7, status: "cancelada" }, agora).cancelada, true);
  eq(a.situacaoAssinatura({ ...t7, teste_ate: "2026-11-01T00:00:00Z" }, agora).estado, "ativa");
  eq(a.situacaoAssinatura({ status: "ativa", plano: "cortesia", teste_ate: "2026-12-09T12:00:00Z", pago_ate: "2027-01-01T00:00:00Z" }, agora).estado, "ativa");
  eq(a.situacaoAssinatura({ status: "cancelada", plano: "mensal", teste_ate: "2026-11-01T00:00:00Z", pago_ate: "2026-12-01T00:00:00Z" }, agora).estado, "vencida");
  eq(a.situacaoAssinatura(null, agora).estado, "vencida");
  eq(a.receitaMensalPlano("anual"), 58.33);
  const r = a.resumoAdmin([
    { plano: "mensal", status: "ativa", pago_ate: "2027-01-01T00:00:00Z", teste_ate: "2026-11-01T00:00:00Z", criado: "2026-11-25T00:00:00Z", ultimo_uso: "2026-12-03T00:00:00Z" },
    { plano: "anual", status: "ativa", pago_ate: "2027-11-01T00:00:00Z", teste_ate: "2026-01-01T00:00:00Z", criado: "2026-01-01T00:00:00Z" },
    { plano: "mensal", status: "cancelada", pago_ate: "2026-12-20T00:00:00Z", teste_ate: "2026-01-01T00:00:00Z", criado: "2026-01-01T00:00:00Z" },
    { plano: "mensal", status: "ativa", teste_ate: "2026-12-08T00:00:00Z", pago_ate: "2026-12-11T00:00:00Z", criado: "2026-12-01T00:00:00Z" },
    { plano: "teste", status: "teste", teste_ate: "2026-11-20T00:00:00Z", criado: "2026-11-13T00:00:00Z" },
    { plano: "mensal", status: "cancelada", teste_ate: "2026-11-01T00:00:00Z", pago_ate: "2026-11-20T00:00:00Z", criado: "2026-10-01T00:00:00Z" },
  ], agora);
  eq([r.total, r.ativas, r.teste, r.semPlano, r.vencidas, r.receita, r.novas30, r.usaram7], [6, 3, 1, 1, 1, 128.33, 3, 1]);
  const quando = new Date("2026-12-04T12:00:00Z"), conta = x => ({ plano: "cortesia", status: "ativa", pago_ate: "2026-12-08T12:00:00Z", criado: "2026-10-05T12:00:00Z", ...x });
  eq([a.venceLogo(conta({}), quando), a.venceLogo(conta({ plano: "mensal" }), quando), a.venceLogo(conta({ plano: "mensal", status: "cancelada" }), quando), a.venceLogo(conta({ pago_ate: "2027-02-01T12:00:00Z" }), quando), a.venceLogo(conta({ pago_ate: "2026-12-01T12:00:00Z" }), quando)], [true, false, true, false, false]);
  eq([a.contaParada(conta({}), 14, quando), a.contaParada(conta({ ultimo_uso: "2026-12-01T12:00:00Z" }), 14, quando), a.contaParada(conta({ criado: "2026-12-02T12:00:00Z" }), 14, quando), a.contaParada(conta({ pago_ate: "2026-11-01T12:00:00Z" }), 14, quando)], [true, false, false, false]);
  eq(a.cadastrosPorMes([conta({}), conta({ criado: "2026-02-10T12:00:00Z" }), conta({ criado: "2025-10-10T12:00:00Z" }), {}], "2026-02-15"), [["2025-09", 0], ["2025-10", 1], ["2025-11", 0], ["2025-12", 0], ["2026-01", 0], ["2026-02", 1]].map(([mk, n]) => ({ mk, n })));

  const mpr = await import(require("url").pathToFileURL(path.join(__dirname, "..", "supabase", "functions", "assinatura", "regras.js")).href);
  for (const k of ["mensal", "anual"]) eq(mpr.PLANOS[k].valor, a.PLANOS_ANKORIX[k].valor, "preço do " + k);
  const uid = "0b8a1c2d-1111-4222-8333-444455556666";
  const ped = mpr.pedidoAssinatura("anual", { id: uid, email: "a@b.com" }, "https://x/", true, agora);
  eq([ped.external_reference, ped.auto_recurring.frequency, ped.auto_recurring.transaction_amount], [uid + "|anual|t", 12, 700]);
  eq(ped.auto_recurring.start_date, "2026-12-11T12:00:00.000Z", "primeira cobrança no 8º dia");
  const semTeste = mpr.pedidoAssinatura("mensal", { id: uid, email: "a@b.com" }, "https://x/", false, agora);
  eq([semTeste.external_reference, semTeste.auto_recurring.start_date], [uid + "|mensal", undefined]);
  eq(mpr.lerReferencia(uid + "|anual|t").teste, true);
  assert.throws(() => mpr.pedidoAssinatura("vip", { id: uid, email: "a@b.com" }, "https://x/"));
  eq(mpr.lerReferencia("lixo|mensal"), null);
  const ok = mpr.mudancaDaAssinatura({ id: 9, status: "authorized", external_reference: uid + "|mensal", next_payment_date: "2027-01-04T12:00:00Z" }, agora);
  eq([ok.user_id, ok.status, ok.plano, ok.pago_ate, ok.teste_usado], [uid, "ativa", "mensal", "2027-01-07T12:00:00.000Z", true]);
  eq(ok.teste_ate, agora.toISOString(), "sem teste: o teste acaba agora");
  // cartão cadastrado com teste: libera até a 1ª cobrança + 3 dias de folga; o teste vai até a cobrança
  const gr = mpr.mudancaDaAssinatura({ id: 9, status: "authorized", external_reference: uid + "|mensal|t", next_payment_date: "2026-12-11T12:00:00Z", summarized: { charged_quantity: 0 } }, agora);
  eq([gr.teste_ate, gr.pago_ate], ["2026-12-11T12:00:00.000Z", "2026-12-14T12:00:00.000Z"]);
  eq(a.situacaoAssinatura({ ...gr, status: "ativa" }, agora).estado, "teste");
  eq(mpr.mudancaDaAssinatura({ id: 9, status: "cancelled", external_reference: uid + "|mensal" }, agora).status, "cancelada");
  eq(mpr.mudancaDaAssinatura({ id: 9, status: "pending", external_reference: uid + "|mensal" }, agora), null);
  // assinatura HMAC do aviso
  const crypto = require("crypto");
  const v1 = crypto.createHmac("sha256", "seg").update("id:123;request-id:req;ts:111;").digest("hex");
  eq(await mpr.avisoAutentico(`ts=111,v1=${v1}`, "req", "123", "seg"), true);
  eq(await mpr.avisoAutentico(`ts=111,v1=${v1}`, "req", "124", "seg"), false);
});

test("integração MCP: dominio.js em dia, protocolo e números iguais aos do site", async () => {
  const ger = require("./gerar-mcp-dominio.js");
  eq(fs.readFileSync(ger.destino, "utf8"), ger.gerar(), "rode node testes/gerar-mcp-dominio.js");
  const m = await import(require("url").pathToFileURL(path.join(__dirname, "..", "supabase", "functions", "mcp", "ferramentas.js")).href);
  const agora = new Date("2026-12-07T15:00:00Z"), hoje = m.hojeBrasil(agora);
  eq(hoje, "2026-12-07");
  eq(m.hojeBrasil(new Date("2026-12-08T02:00:00Z")), "2026-12-07", "23h no Brasil ainda é o mesmo dia");
  const demo = d.enriquecerDemo(d.gerarDemo(hoje));
  const cliente = { id: "c-mcp", nome: "Pousada Serra Azul", tipo: "cliente", tel: "(75) 99876-5432" };
  demo.cfg.contatos = [...(demo.cfg.contatos || []), cliente];
  demo.itens.push({ id: "x1", tipo: "entrada", status: "previsto", valor: 300, data: "2026-12-01", forma: "pix", contatoId: "c-mcp", desc: "Passeio grupo" });
  demo.itens.push({ id: "x2", tipo: "entrada", status: "previsto", valor: 450, data: "2026-12-20", forma: "pix", contatoId: "c-mcp", desc: "Passeio grupo", parcela: "2/2" });
  // como o site guarda: cfg + um documento por mês
  const porMes = {};
  for (const l of demo.itens) (porMes[l.data.slice(0, 7)] = porMes[l.data.slice(0, 7)] || []).push(l);
  const linhas = [{ id: "_conta", dados: {} }, { id: "cfg", dados: demo.cfg }, ...Object.entries(porMes).map(([mk, itens]) => ({ id: "m-" + mk, dados: { itens } }))];
  const dados = m.montarDados(linhas);
  eq(dados.itens.length, demo.itens.length);
  const carregar = async () => dados;
  const chamar = async (name, args = {}) => (await m.tratarMensagem({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, carregar, agora)).result;

  // protocolo
  const ini = await m.tratarMensagem({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } } }, carregar, agora);
  eq([ini.result.protocolVersion, ini.result.serverInfo.name, !!ini.result.capabilities.tools], ["2025-03-26", "alivio", true]);
  eq(await m.tratarMensagem({ jsonrpc: "2.0", method: "notifications/initialized" }, carregar, agora), null);
  const lista = (await m.tratarMensagem({ jsonrpc: "2.0", id: 2, method: "tools/list" }, carregar, agora)).result.tools;
  eq(lista.map(t => t.name), ["resumo_financeiro", "contas_a_receber", "contas_a_pagar", "lancamentos", "resultado_do_mes", "projecao_de_caixa", "situacao_do_cliente"]);
  assert(lista.every(t => t.annotations.readOnlyHint === true && t.inputSchema.type === "object"));
  eq((await m.tratarMensagem({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "apagar_tudo" } }, carregar, agora)).error.code, -32602);
  eq((await m.tratarMensagem({ jsonrpc: "2.0", id: 4, method: "resources/list" }, carregar, agora)).error.code, -32601);
  eq((await m.tratarMensagem({ foo: 1 }, carregar, agora)).error.code, -32600);
  assert((await chamar("lancamentos", { de: "2026-12-01" })).isError, "sem ate");
  assert((await chamar("lancamentos", { de: "2026-01-01", ate: "2027-06-01" })).isError, "período longo");
  assert((await chamar("contas_a_pagar", { limite: 999 })).isError);
  assert((await chamar("resumo_financeiro", { hack: 1 })).isError, "parâmetro desconhecido");

  // números iguais aos do site
  const cfg = dados.cfg, itens = dados.itens;
  const med = d.ritmoCaixa(itens, hoje), comImp = itens.concat(d.impostoEstimado(itens, cfg.imposto, hoje, null));
  const res = (await chamar("resumo_financeiro")).structuredContent;
  eq(res.saldo_hoje, d.saldoRealizado(itens, cfg, hoje));
  const fimMes = "2026-12-31", aMes = d.analisa(d.serie(comImp, cfg, hoje, hoje, fimMes, med));
  eq(res.previsao_fim_do_mes, { data: fimMes, saldo: aMes.fim.v });
  const a30 = d.analisa(d.serie(comImp, cfg, hoje, hoje, "2027-01-06", med));
  eq(res.menor_saldo_30_dias, { data: a30.min.d, saldo: a30.min.v });
  const rm = d.resumoMes(d.itensResultado(itens, cfg.imposto, hoje, cfg.saldoData), "2026-12");
  eq(res.mes_atual.resultado, Math.round(rm.resultado * 100) / 100);
  const rmes = (await chamar("resultado_do_mes", { mes: "2026-11" })).structuredContent;
  const rn = d.resumoMes(d.itensResultado(itens, cfg.imposto, hoje, cfg.saldoData), "2026-11");
  eq([rmes.entradas, rmes.saidas], [Math.round(rn.entradas * 100) / 100, Math.round(rn.saidas * 100) / 100]);
  const proj = (await chamar("projecao_de_caixa", { dias: 30 })).structuredContent;
  eq(proj.menor_saldo, res.menor_saldo_30_dias);
  eq(proj.pontos.length, 31);
  eq((await chamar("projecao_de_caixa", { dias: 180 })).structuredContent.observacao, "pontos semanais");
  const rec = (await chamar("contas_a_receber", { limite: 5 })).structuredContent;
  eq(rec.total, Math.round(itens.filter(l => l.status === "previsto" && l.tipo === "entrada").reduce((a, l) => a + l.valor, 0) * 100) / 100);
  assert(rec.contas.length <= 5 && rec.contas.every((c, i, arr) => !i || arr[i - 1].data <= c.data));
  const lan = (await chamar("lancamentos", { de: "2026-12-01", ate: "2026-12-31", busca: "passeio" })).structuredContent;
  eq(lan.quantidade, 2);
  eq(lan.lancamentos[0].contato, "Pousada Serra Azul");

  // cliente pelo telefone (com +55 e sem máscara) ou pelo nome
  for (const busca of [{ telefone: "+55 75 99876-5432" }, { telefone: "75998765432" }, { nome: "serra azul" }]) {
    const c = (await chamar("situacao_do_cliente", busca)).structuredContent;
    eq([c.encontrados, c.contatos[0].a_receber, c.contatos[0].atrasado, c.contatos[0].em_aberto.length], [1, 750, 300, 2], JSON.stringify(busca));
    eq(c.contatos[0].em_aberto[0].vencido, true);
  }
  eq((await chamar("situacao_do_cliente", { telefone: "11 91111-2222" })).structuredContent.encontrados, 0);
  assert((await chamar("situacao_do_cliente", {})).isError);
  // conta vazia: responde sem quebrar
  const vazio = m.montarDados([{ id: "_conta", dados: {} }]);
  const rv = (await m.tratarMensagem({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "resumo_financeiro", arguments: {} } }, async () => vazio, agora)).result.structuredContent;
  eq([rv.saldo_hoje, rv.a_receber.total, rv.situacao], [0, 0, "saudável"]);
});

const regrasCrm = () => import(require("url").pathToFileURL(path.join(__dirname, "..", "supabase", "functions", "crm-recebimentos", "regras.js")).href);
test("CRM: traduz os recebimentos e avisa o que não entendeu", async () => {
  const r = await regrasCrm();
  const bom = { id: "p1", recebido_em: "2026-12-11T01:30:00.000Z", valor: 150.5, forma: "cartao_credito", cliente: { id: "c1", nome: "Ana", telefone: null }, oportunidade: { id: "o1", titulo: "Passeio" }, observacao: null };
  eq(r.traduzir(bom), { id: "p1", data: "2026-12-10", valor: 150.5, forma: "credito", cliente: "Ana", desc: "Passeio · Ana" });
  eq(r.traduzir({ ...bom, forma: "boleto" }).forma, "outra");
  for (const ruim of [null, { ...bom, id: "" }, { ...bom, valor: 0 }, { ...bom, valor: "1.234,50" }, { ...bom, recebido_em: "ontem" }]) eq(r.traduzir(ruim), null);
  const l = r.traduzirLista({ quantidade: 3, recebimentos: [bom, { valor: 1 }, { ...bom, status: "estornado" }] });
  eq([l.recebimentos.length, l.ilegiveis, l.cortado], [1, 1, false]);
  eq(r.traduzirLista({ quantidade: 9, recebimentos: [bom] }).cortado, true);
  assert.throws(() => r.traduzirLista({}));
  eq(r.erroPeriodo("2026-12-01", "2026-12-31"), "");
  for (const u of ["http://crm.com/api/mcp", "https://localhost/x", "https://10.0.0.1/x", "https://0x7f000001/", "https://[::1]/x", "https://a:b@crm.com/", "https://crm.com:8443/", "https://x.internal/", "nada"]) eq(r.limparUrl(u), null, u);
  eq(r.limparUrl(" https://crm.exemplo.com/api/mcp "), "https://crm.exemplo.com/api/mcp");
  eq(r.erroChave("crm_" + "a1".repeat(24)), "");
  for (const k of ["", "crm_site_" + "a1".repeat(24), "alv_" + "a1".repeat(24), "crm_123"]) assert(r.erroChave(k), k);
  for (const p of [["", "2026-12-01"], ["2026-12-02", "2026-12-01"], ["2024-01-01", "2026-12-01"], ["2026-02-31", "2026-03-01"]]) assert(r.erroPeriodo(...p), p.join());
});
test("CRM: conversa MCP em JSON ou SSE, com sessão, e só lê", async () => {
  const r = await regrasCrm();
  const lista = { quantidade: 1, recebimentos: [{ id: "p1", recebido_em: "2026-12-10", valor: 10, forma: "pix" }] };
  for (const sse of [false, true]) {
    const pedidos = [];
    const buscar = async (url, o) => {
      const m = JSON.parse(o.body);
      pedidos.push([m.method, o.headers["Mcp-Session-Id"], o.headers.Authorization, m.params && m.params.name]);
      if (m.id === undefined) return new Response(null, { status: 202 });
      const corpo = JSON.stringify({ jsonrpc: "2.0", id: m.id, result: m.method === "initialize" ? { protocolVersion: "2025-06-18" } : { content: [{ type: "text", text: JSON.stringify(lista) }] } });
      return new Response(sse ? `event: message\ndata: ${corpo}\n\n` : corpo, { headers: { "Content-Type": sse ? "text/event-stream" : "application/json", "Mcp-Session-Id": "s1" } });
    };
    eq((await r.buscarRecebimentos({ url: "https://x", token: "t", de: "2026-12-01", ate: "2026-12-10", buscar })).recebimentos.map(p => p.id), ["p1"]);
    eq(pedidos, [["initialize", undefined, "Bearer t", undefined], ["notifications/initialized", "s1", "Bearer t", undefined], ["tools/call", "s1", "Bearer t", "listar_recebimentos"]]);
  }
  await assert.rejects(r.buscarRecebimentos({ url: "https://x", token: "t", buscar: async () => new Response("", { status: 401 }) }), /chave/);
  await assert.rejects(r.buscarRecebimentos({ url: "https://x", token: "t", buscar: async () => new Response("<html>segredo") }), e => /não respondeu como/.test(e.message) && !/segredo/.test(e.message));
  assert.throws(() => r.conteudo({ isError: true, content: [{ type: "text", text: "sem permissão" }] }), /sem permissão/);
});
test("CRM: não duplica e só dá baixa no cliente certo", () => {
  const p = (id, valor, cliente, data = "2026-12-10") => ({ id, valor, cliente, data, forma: "pix", desc: cliente });
  const contatos = [{ id: "a", nome: "Ána" }, { id: "b", nome: "Bia" }];
  const l = (id, valor, extra) => ({ id, valor, data: "2026-12-11", tipo: "entrada", status: "previsto", forma: "fiado", ...extra });
  const itens = [l("1", 100, { contatoId: "b" }), l("2", 100, { contatoId: "a" }), l("3", 50, { status: "realizado", crmId: "velho" }),
    l("4", 70, { status: "realizado" }), l("5", 30, { contatoId: "b" })];
  const ver = ps => d.prepararCrm(ps, itens, contatos).map(r => [r.crmId, r.incluir, r.dup, r.repetido, r.prev]);
  eq(ver([p("n1", 100, "Ana"), p("velho", 50, "Ana"), p("n2", 70, "Ana"), p("n3", 70, "Ana"), p("n4", 30, "Ana"), p("n4", 30, "Ana")]), [
    ["n1", true, false, false, "2"],
    ["velho", false, true, false, null],
    ["n2", false, false, true, null],     // já entrou à mão ou pelo extrato
    ["n3", true, false, false, null],     // o segundo de mesmo valor é outro pagamento
    ["n4", true, false, false, null],     // o previsto de 30 é da Bia
    ["n4", false, true, false, null],     // repetido na mesma resposta
  ]);
  const usados = new Set();
  eq(d.achaDoCrm({ data: "2026-12-12", valor: 50 }, itens, usados).id, "3");
  eq(d.achaDoCrm({ data: "2026-12-12", valor: -50 }, itens, usados), null);
  eq(d.achaDoCrm({ data: "2026-12-20", valor: 50 }, itens, usados), null);
});
test("CRM: o backup guarda a marca do pagamento", () => {
  const l = { id: "1", tipo: "entrada", status: "realizado", data: "2026-12-10", valor: 10, forma: "pix", origem: "crm", crmId: "p1" };
  const b = d.lerBackup(JSON.stringify({ app: "caixacerto", cfg: { saldoData: "2026-12-01" }, months: { "2026-12": [l] } }));
  eq([b.months["2026-12"][0].origem, b.months["2026-12"][0].crmId], ["crm", "p1"]);
});

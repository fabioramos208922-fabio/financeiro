/* Traz as contas e os caixas do Supabase para o banco próprio do Ankorix.
   As senhas do Supabase já são bcrypt: cada pessoa entra com a MESMA senha de antes.
   Cada conta do Supabase vira uma empresa com a pessoa como admin; o teste grátis e o pago continuam.

   Uso (na VPS ou no PC, uma vez, antes de trocar o endereço do site):
     SUPABASE_DB_URL="postgresql://postgres.SEU-PROJETO:SENHA@...pooler.supabase.com:5432/postgres" \
     DATABASE_URL="postgresql://ankorix:SENHA@localhost:5432/ankorix" \
     node scripts/importar-supabase.js            (só mostra o que faria)
     node scripts/importar-supabase.js --gravar   (grava de verdade)
   Pode rodar de novo: quem já foi importado (mesmo e-mail) é pulado. */
const { Client } = require("pg");
const { criarBanco } = require("../src/banco");

const gravar = process.argv.includes("--gravar");

(async () => {
  if (!process.env.SUPABASE_DB_URL) throw new Error("Defina SUPABASE_DB_URL (Supabase > Connect > Session pooler).");
  const origem = new Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: process.env.SUPABASE_SEM_SSL ? false : { rejectUnauthorized: false } });
  await origem.connect();
  const destino = criarBanco();
  await destino.migrar();
  try {
    const contas = (await origem.query(`select id, lower(email) as email, encrypted_password, email_confirmed_at, created_at
                                         from auth.users where email is not null and deleted_at is null order by created_at`)).rows;
    const admins = new Set((await origem.query("select lower(email) as email from public.admins").catch(() => ({ rows: [] }))).rows.map(r => r.email));
    let feitas = 0, puladas = 0, docs = 0;
    for (const c of contas) {
      if (await destino.um("select 1 from usuarios where email = $1", [c.email])) { puladas++; continue; }
      const documentos = (await origem.query("select id, dados, atualizado from public.documentos where user_id = $1", [c.id])).rows
        .filter(d => /^(cfg|m-\d{4}-\d{2})$/.test(d.id));
      const a = (await origem.query("select plano, status, teste_ate, pago_ate, mp_assinatura, criado from public.assinaturas where user_id = $1", [c.id])
        .catch(() => ({ rows: [] }))).rows[0];
      const cfg = documentos.find(d => d.id === "cfg");
      const nome = (cfg && cfg.dados && typeof cfg.dados.nome === "string" && cfg.dados.nome.trim()) || "Meu negócio";
      console.log(`${gravar ? "importando" : "vai importar"}: ${c.email} · "${nome}" · ${documentos.length} documentos · ${a ? a.plano : "sem assinatura"}${admins.has(c.email) ? " · ADMIN" : ""}`);
      if (!gravar) { feitas++; docs += documentos.length; continue; }
      // bcrypt do Supabase ($2a$/$2b$) é lido direto pelo bcryptjs; sem senha (só Google) a pessoa usa "Esqueci a senha"
      const hashOk = /^\$2[aby]\$\d\d\$/.test(c.encrypted_password || "") ? c.encrypted_password : null;
      await destino.transacao(async t => {
        const emp = await t.um("insert into empresas (nome, criado) values ($1, $2) returning id", [nome.slice(0, 120), c.created_at]);
        await t.q(`insert into usuarios (empresa_id, email, senha_hash, papel, dono_sistema, email_confirmado, criado)
                   values ($1, $2, $3, 'admin', $4, $5, $6)`, [emp.id, c.email, hashOk, admins.has(c.email), c.email_confirmed_at, c.created_at]);
        await t.q(`insert into assinaturas (empresa_id, plano, status, teste_ate, pago_ate, mp_assinatura, criado)
                   values ($1, coalesce($2, 'teste'), coalesce($3, 'teste'), coalesce($4, now() + interval '7 days'), $5, $6, coalesce($7, now()))`,
          [emp.id, a && a.plano, a && a.status, a && a.teste_ate, a && a.pago_ate, a && a.mp_assinatura, a && a.criado]);
        for (const d of documentos)
          await t.q("insert into documentos (empresa_id, id, dados, atualizado) values ($1, $2, $3, $4)", [emp.id, d.id, JSON.stringify(d.dados), d.atualizado]);
        await t.q("insert into auditoria (empresa_id, acao, detalhes) values ($1, 'importado_do_supabase', $2)",
          [emp.id, JSON.stringify({ documentos: documentos.length })]);
      });
      feitas++; docs += documentos.length;
    }
    console.log(`\n${gravar ? "Importadas" : "Seriam importadas"}: ${feitas} contas e ${docs} documentos. Já existiam: ${puladas}.`);
    if (!gravar) console.log("Nada foi gravado. Rode de novo com --gravar para importar.");
    console.log("Atenção: assinaturas pagas no Mercado Pago apontam para o aviso do Supabase. Troque a URL do webhook para https://SEU-DOMINIO/api/webhooks/mercadopago.");
  } finally {
    await origem.end();
    await destino.fechar();
  }
})().catch(e => { console.error(e.message); process.exit(1); });

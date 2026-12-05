/* Sobe o servidor do Ankorix. Em produção roda no Docker, atrás do Caddy (HTTPS). */
const http = require("node:http");
const { criarBanco } = require("./banco");
const { criarApp } = require("./app");
const { log } = require("./log");

function conferirAmbiente() {
  const falta = ["DATABASE_URL", "SITE_URL"].filter(k => !process.env[k]);
  if (process.env.NODE_ENV === "production") {
    const site = String(process.env.SITE_URL || "");
    if (!site.startsWith("https://") && !/^http:\/\/localhost[:/]/.test(site)) falta.push("SITE_URL com https://");
    if ((process.env.EMAIL_MODO || "resend") === "resend") falta.push(...["RESEND_API_KEY", "EMAIL_REMETENTE"].filter(k => !process.env[k]));
  }
  if (falta.length) throw new Error("Faltam variáveis: " + falta.join(", "));
}

async function main() {
  conferirAmbiente();
  const banco = criarBanco();
  const novas = await banco.migrar();
  if (novas.length) log("info", "migracoes_aplicadas", { novas });
  const porta = Number(process.env.PORT || 3100);
  const srv = http.createServer(criarApp({ banco }));
  srv.headersTimeout = 20000;
  srv.requestTimeout = 30000;
  srv.listen(porta, () => log("info", "servidor_no_ar", { porta }));

  // limpeza diária de sessões e links vencidos
  setInterval(() => {
    banco.q("delete from sessoes where expira < now()").catch(() => {});
    banco.q("delete from renovacoes where expira < now() - interval '1 day'").catch(() => {});
    banco.q("delete from links_email where expira < now() - interval '7 days'").catch(() => {});
  }, 24 * 60 * 60 * 1000).unref();

  const parar = () => srv.close(() => banco.fechar().then(() => process.exit(0)));
  process.on("SIGTERM", parar);
  process.on("SIGINT", parar);
}

main().catch(e => { log("error", "falha_ao_subir", { mensagem: e.message }); process.exit(1); });

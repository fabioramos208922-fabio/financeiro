/* Sobe o servidor no PC para testar: Postgres local (porta 5440), e-mails só no log,
   e o próprio servidor entrega o site (em produção quem entrega é o Caddy). */
const path = require("node:path");
process.env.DATABASE_URL ||= "postgresql://ankorix@127.0.0.1:5440/ankorix";
process.env.SITE_URL ||= "http://localhost:3100/";
process.env.SERVIR_SITE ||= path.join(__dirname, "..", "..");
process.env.EMAIL_MODO ||= "teste";
require("../src/servidor");

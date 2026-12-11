/* Conversa com o servidor próprio do Alívio (pasta servidor/), quando o site é servido por ele.
   A sessão fica num cookie HttpOnly (o JavaScript não lê); toda gravação leva o token CSRF.
   No GitHub Pages não há servidor: servidorLigado fica false e o app segue com o Supabase. */
let servidorLigado = false, csrfServidor = null;

/* O próprio servidor responde /healthz com { servico: "ankorix" }. */
async function detectarServidor() {
  if (location.hostname.endsWith(".github.io")) return false; // ali nunca há servidor: não gasta uma ida à internet
  try {
    const r = await fetch("/healthz", { cache: "no-store" });
    servidorLigado = r.ok && (await r.json()).servico === "ankorix";
  } catch (e) { servidorLigado = false; }
  return servidorLigado;
}

class ErroServidor extends Error {
  constructor(status, corpo) {
    super((corpo && corpo.erro) || `O servidor respondeu ${status}`);
    this.status = status;
    this.code = (corpo && corpo.codigo) || "";
  }
}

let renovando = null;
/* Sessão de 8 horas venceu: troca pelo cookie de renovação (30 dias) e segue. */
function renovarSessao() {
  if (!renovando) {
    renovando = fetch("/api/auth/renovar", { method: "POST", credentials: "same-origin" })
      .then(async r => { const j = await r.json().catch(() => ({})); if (r.ok) csrfServidor = j.csrf; return r.ok; })
      .catch(() => false)
      .finally(() => { setTimeout(() => { renovando = null; }, 0); });
  }
  return renovando;
}

async function api(metodo, caminho, corpo, tentarRenovar = true) {
  const cab = { "Content-Type": "application/json" };
  if (metodo !== "GET" && csrfServidor) cab["X-CSRF-Token"] = csrfServidor;
  let r;
  try {
    r = await fetch(caminho, { method: metodo, headers: cab, credentials: "same-origin", cache: "no-store",
      body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  } catch (e) {
    throw Object.assign(new Error("Sem conexão. Verifique a internet e tente de novo."), { code: "rede" });
  }
  const j = await r.json().catch(() => ({}));
  if (j && j.csrf) csrfServidor = j.csrf;
  if (r.status === 401 && tentarRenovar && !caminho.startsWith("/api/auth/") && await renovarSessao()) return api(metodo, caminho, corpo, false);
  if (r.status === 403 && j.codigo === "CSRF" && tentarRenovar) {
    const c = await api("GET", "/api/auth/csrf", undefined, false).catch(() => null);
    if (c) return api(metodo, caminho, corpo, false);
  }
  if (!r.ok) throw new ErroServidor(r.status, j);
  return j;
}

/* Mesma forma da coleção do Supabase/Claude (doc().set/delete e onSnapshot), para estado.js não mudar. */
function colecaoServidor() {
  return {
    doc: id => ({
      set: dados => api("PUT", "/api/documentos/" + encodeURIComponent(id), { dados }).catch(e => {
        if (e.status === 402) throw Object.assign(e, { code: "assinatura" });
        throw e;
      }),
      delete: () => api("DELETE", "/api/documentos/" + encodeURIComponent(id)),
    }),
    onSnapshot(cb, erro) {
      let ultimo = null;
      const ler = async () => {
        let j;
        try { j = await api("GET", "/api/documentos"); }
        catch (e) { erro({ code: e.status === 401 ? "revoked" : e.code }); return; }
        const texto = JSON.stringify(j.documentos.map(d => [d.id, d.versao]));
        if (texto === ultimo) return;     // nada mudou: não redesenha
        ultimo = texto;
        cb({ metadata: { fromCache: false }, docs: j.documentos.map(d => ({ id: d.id, data: () => d.dados })) });
      };
      ler();
      // Ao voltar para a página, traz o que foi lançado em outro aparelho.
      document.addEventListener("visibilitychange", () => { if (!document.hidden) ler(); });
    },
  };
}

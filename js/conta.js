/* Login: cada pessoa entra com e-mail e senha e vê só os dados da própria empresa.
   No servidor próprio do Alívio (servidor/) usa a API dele (js/servidor.js); no GitHub Pages usa o Supabase.
   Sem nenhum dos dois, nada aqui é usado e o app segue só no navegador. */
const hashInicial = location.hash;        // o Supabase limpa o endereço ao ler o link do e-mail
const buscaInicial = location.search;     // erros da volta do Google podem vir aqui
const PROVEDORES = { google: "Google" };
const provedorLigado = p => p === "google" && SUPABASE_GOOGLE && !servidorLigado;
const senhaMinima = () => (servidorLigado ? 8 : 6);
let sb = null, usuario = null;

const nuvemConfigurada = () => !!(SUPABASE_URL && SUPABASE_CHAVE);

function clienteSupabase() {
  if (!sb && nuvemConfigurada() && window.supabase) sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_CHAVE);
  return sb;
}

/* A biblioteca do Supabase só é baixada quando o site não está no servidor próprio. */
function carregarSupabase() {
  if (window.supabase) return Promise.resolve();
  return new Promise((ok, falha) => {
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
    s.onload = ok;
    s.onerror = () => falha(new Error("Biblioteca do Supabase não carregou"));
    document.head.appendChild(s);
  });
}

/* Mesma forma da coleção do Claude (doc().set/delete e onSnapshot), para estado.js
   gravar e ler do mesmo jeito. Cada mês e a configuração são uma linha da tabela. */
/* lerDocumentos(uid) já começa a buscar: a entrada pede os dados junto com a assinatura, em vez de um depois do outro. */
const lerDocumentos = uid => Promise.resolve(sb.from("documentos").select("id,dados").eq("user_id", uid));
function colecaoSupabase(uid, primeira) {
  const tabela = () => sb.from("documentos");
  const conferir = ({ error }) => {
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
  };
  return {
    doc: id => ({
      set: async dados => conferir(await tabela().upsert({ user_id: uid, id, dados, atualizado: new Date().toISOString() })),
      delete: async () => conferir(await tabela().delete().eq("user_id", uid).eq("id", id)),
    }),
    onSnapshot(cb, erro) {
      let ultimo = null;
      const ler = async () => {
        const { data, error } = await (primeira || lerDocumentos(uid));
        primeira = null;
        if (error) { erro({ code: error.code }); return; }
        const texto = JSON.stringify(data);
        if (texto === ultimo) return;     // nada mudou: não redesenha
        ultimo = texto;
        cb({ metadata: { fromCache: false }, docs: data.map(r => ({ id: r.id, data: () => r.dados })) });
      };
      ler();
      // Ao voltar para a página, traz o que foi lançado em outro aparelho.
      document.addEventListener("visibilitychange", () => { if (!document.hidden) ler(); });
    },
  };
}

/* ---------- tela de login ---------- */
const MODOS_LOGIN = {
  entrar:  { titulo: "Entrar", texto: "Use seu e-mail e senha para ver o seu caixa.", botao: "Entrar", senha: "current-password", troca: "Criar conta" },
  criar:   { titulo: "Criar conta", texto: "Escolha o plano e use 7 dias grátis. Cada conta tem o seu próprio caixa.", botao: "Criar conta e começar grátis", senha: "new-password", troca: "Já tenho conta" },
  esqueci: { titulo: "Esqueci a senha", texto: "Enviamos um link para você criar uma senha nova.", botao: "Enviar link", senha: null, troca: "Voltar" },
  nova:    { titulo: "Senha nova", texto: "Escolha a nova senha da sua conta.", botao: "Salvar senha", senha: "new-password", troca: null },
};
let modoLogin = "entrar";
let bloqueioLoginAte = 0, timerBloqueioLogin = null;
const planoEscolhido = () => (document.querySelector("input[name=lgPlano]:checked") || {}).value || "mensal";
/* Versão dos Termos de Uso e da Política de Privacidade (termos.html e privacidade.html).
   Mude junto com a data das páginas: fica guardada na conta como prova do aceite. */
const TERMOS_VERSAO = "2026-12-04";

function modoDoLogin(m, msg) {
  modoLogin = m;
  const c = MODOS_LOGIN[m];
  $("#lgTitulo").textContent = c.titulo;
  $("#lgTexto").textContent = c.texto;
  $("#lgBotaoTxt").textContent = c.botao;
  $("#lgEmailWrap").hidden = m === "nova";
  $("#lgSenhaWrap").hidden = !c.senha;
  if (c.senha) $("#lgSenha").autocomplete = c.senha;
  $("#lgSenha").value = "";
  verSenha(false);
  $("#lgEsqueci").hidden = m !== "entrar";
  $("#lgPlanos").hidden = m !== "criar";
  $("#lgOutro").hidden = !c.troca;
  $$("[data-provedor]").forEach(b => { b.hidden = !provedorLigado(b.dataset.provedor) || m !== "entrar" && m !== "criar"; });
  $("#lgTrocaTxt").textContent = c.troca || "";
  avisoLogin(msg || "");
  setTimeout(() => (m === "nova" ? $("#lgSenha") : $("#lgEmail")).focus(), 30);
}

function verSenha(ver) {
  $("#lgSenha").type = ver ? "text" : "password";
  $("#lgOlho").setAttribute("aria-pressed", ver);
  $("#lgOlho").setAttribute("aria-label", ver ? "Esconder senha" : "Mostrar senha");
}
$("#lgOlho").onclick = () => verSenha($("#lgSenha").type === "password");

function avisoLogin(msg, bom) {
  $("#lgMsg").textContent = msg;
  $("#lgMsg").classList.toggle("bom", !!bom);
}

function iniciarBloqueioLogin(segundos = 60) {
  bloqueioLoginAte = Date.now() + segundos * 1000;
  clearInterval(timerBloqueioLogin);
  const atualizar = () => {
    const restante = Math.ceil((bloqueioLoginAte - Date.now()) / 1000);
    if (restante <= 0) { clearInterval(timerBloqueioLogin); timerBloqueioLogin = null; avisoLogin(""); return; }
    avisoLogin(`Muitas tentativas. Aguarde ${restante}s e tente novamente.`);
  };
  atualizar();
  timerBloqueioLogin = setInterval(atualizar, 1000);
}

function traduzErro(e) {
  if (e instanceof ErroServidor || (e && e.code === "rede")) return e.message;
  const c = (e && e.code) || "", m = ((e && e.message) || "").toLowerCase();
  if (c === "invalid_credentials" || m.includes("invalid login")) return "E-mail ou senha incorretos.";
  if (c === "email_not_confirmed" || m.includes("not confirmed")) return "Confirme seu e-mail pelo link que enviamos antes de entrar.";
  if (c === "user_already_exists" || m.includes("already registered")) return "Já existe uma conta com este e-mail. Clique em \"Já tenho conta\".";
  if (c === "weak_password" || m.includes("at least")) return "A senha precisa ter pelo menos 6 caracteres.";
  if (c === "same_password") return "A senha nova precisa ser diferente da antiga.";
  if (m.includes("provider is not enabled") || m.includes("unsupported provider")) return "Esse jeito de entrar ainda não foi ligado no Supabase.";
  if (c.includes("rate_limit") || c.includes("over_email_send_rate_limit") || m.includes("rate limit") || m.includes("too many requests")) return "Muitas tentativas. Aguarde alguns minutos antes de tentar novamente.";
  if (m.includes("fetch") || m.includes("network")) return "Sem conexão. Verifique a internet e tente de novo.";
  return "Não deu certo: " + ((e && e.message) || "erro desconhecido");
}

/* Mostra a tela de login e só termina quando houver uma sessão aberta. */
function pedirLogin(modo, msg) {
  $("#telaLogin").hidden = false;
  modoDoLogin(modo, msg);
  return new Promise(resolve => {
    const endereco = location.origin + location.pathname;
    $("#lgEsqueci").onclick = () => modoDoLogin("esqueci");
    $("#lgTroca").onclick = () => modoDoLogin(modoLogin === "entrar" ? "criar" : "entrar");
    const travar = sim => $$("#fmLogin .lg-botao").forEach(b => { b.disabled = sim; });
    // Vai para a página do Google; na volta, entrarNaConta() encontra a sessão já aberta.
    $$("[data-provedor]").forEach(b => {
      b.onclick = async () => {
        const p = b.dataset.provedor;
        travar(true);
        avisoLogin(`Abrindo o ${PROVEDORES[p]}…`, true);
        try { sessionStorage.setItem(PREFIXO + "provedor", p); } catch (e) { /* sem armazenamento */ }
        try {
          const { error } = await sb.auth.signInWithOAuth({ provider: p, options: { redirectTo: endereco } });
          if (error) throw error;
        } catch (erro) {
          avisoLogin(traduzErro(erro));
          travar(false);
        }
      };
    });
    $("#fmLogin").onsubmit = async e => {
      e.preventDefault();
      if (Date.now() < bloqueioLoginAte) { iniciarBloqueioLogin(Math.ceil((bloqueioLoginAte - Date.now()) / 1000)); return; }
      const email = $("#lgEmail").value.trim(), senha = $("#lgSenha").value;
      if (modoLogin !== "nova" && !/^\S+@\S+\.\S+$/.test(email)) { avisoLogin("Escreva um e-mail válido."); return; }
      if (MODOS_LOGIN[modoLogin].senha && senha.length < senhaMinima()) { avisoLogin(`A senha precisa ter pelo menos ${senhaMinima()} caracteres.`); return; }
      if (modoLogin === "criar" && !$("#lgAceite").checked) { avisoLogin("Para criar a conta, marque que leu e aceita os Termos de Uso e a Política de Privacidade."); return; }
      travar(true);
      $("#lgBotaoTxt").textContent = "Aguarde";
      avisoLogin("");
      try {
        if (servidorLigado) {
          const fim = await loginServidor(email, senha);
          if (fim) { $("#telaLogin").hidden = true; resolve(fim); }
          return;
        }
        let r;
        if (modoLogin === "entrar") r = await sb.auth.signInWithPassword({ email, password: senha });
        else if (modoLogin === "criar") r = await sb.auth.signUp({ email, password: senha, options: { emailRedirectTo: endereco, data: { plano: planoEscolhido(), termos: TERMOS_VERSAO } } });
        else if (modoLogin === "esqueci") r = await sb.auth.resetPasswordForEmail(email, { redirectTo: endereco });
        else r = await sb.auth.updateUser({ password: senha });
        if (r.error) throw r.error;

        if (modoLogin === "esqueci") { modoDoLogin("entrar"); avisoLogin("Se houver conta com este e-mail, o link chega em instantes. Veja também o spam.", true); return; }
        if (modoLogin === "criar" && !r.data.session) {
          modoDoLogin("entrar");
          $("#lgEmail").value = email;
          avisoLogin("Conta criada! Abra o link que enviamos para " + email + ". Ao entrar, você cadastra o cartão e começa os 7 dias grátis.", true);
          return;
        }
        const { data } = await sb.auth.getSession();
        if (!data.session) throw new Error("sessão não aberta");
        $("#telaLogin").hidden = true;
        if (modoLogin === "nova") toast("Senha nova salva.");
        resolve(data.session);
      } catch (erro) {
        if (erro && (erro.status === 429 || String(erro.code || "").includes("rate_limit") || String(erro.code || "").includes("over_email_send_rate_limit"))) {
          iniciarBloqueioLogin(Number(erro.retryAfter || erro.retry_after || 60));
        } else avisoLogin(traduzErro(erro));
      } finally {
        travar(false);
        $("#lgBotaoTxt").textContent = MODOS_LOGIN[modoLogin].botao;
      }
    };
  });
}

/* Um passo do formulário de login no servidor próprio. Devolve a conta quando entrou; senão null. */
let tokenDoLink = "";
async function loginServidor(email, senha) {
  if (modoLogin === "entrar") {
    await api("POST", "/api/auth/login", { email, senha });
    return api("GET", "/api/eu");
  }
  if (modoLogin === "criar") {
    await api("POST", "/api/auth/cadastro", { email, senha, plano: planoEscolhido(), termos: TERMOS_VERSAO });
    modoDoLogin("entrar");
    $("#lgEmail").value = email;
    avisoLogin("Conta criada! Abra o link que enviamos para " + email + " (veja também o spam). Ao entrar, você cadastra o cartão e começa os 7 dias grátis.", true);
    return null;
  }
  if (modoLogin === "esqueci") {
    await api("POST", "/api/auth/esqueci", { email });
    modoDoLogin("entrar");
    avisoLogin("Se houver conta com este e-mail, o link chega em instantes. Veja também o spam.", true);
    return null;
  }
  await api("POST", "/api/auth/nova-senha", { token: tokenDoLink, senha });
  tokenDoLink = "";
  modoDoLogin("entrar");
  avisoLogin("Senha salva. Agora entre com ela.", true);
  return null;
}

/* Servidor próprio: abre a sessão (ou pede login) e devolve a coleção da empresa. */
let contaServidor = null;
async function entrarNoServidor() {
  setSync("Verificando login…");
  const busca = new URLSearchParams(buscaInicial);
  if (busca.has("confirmar") || busca.has("senha") || busca.has("convite")) history.replaceState(null, "", location.pathname);
  let aviso = "";
  if (busca.get("confirmar")) {
    try { await api("POST", "/api/auth/confirmar", { token: busca.get("confirmar") }); aviso = "E-mail confirmado! Agora entre com sua senha."; }
    catch (e) { aviso = traduzErro(e); }
  }
  let eu = null;
  if (busca.get("senha") || busca.get("convite")) {
    tokenDoLink = busca.get("senha") || busca.get("convite");
    eu = await pedirLogin("nova", busca.get("convite") ? "Bem-vindo! Crie sua senha para entrar no caixa da empresa." : "");
  } else {
    try {
      eu = await api("GET", "/api/eu");
      await api("GET", "/api/auth/csrf");
    } catch (e) {
      if (e.status !== 401) throw e;
    }
  }
  if (!eu) eu = await pedirLogin("entrar", aviso);
  contaServidor = eu;
  usuario = { id: eu.usuario.id, email: eu.usuario.email };
  $("#contaEmail").textContent = $("#cfContaEmail").textContent = usuario.email;
  $("#contaLat").hidden = $("#cfConta").hidden = false;
  await carregarAssinatura();
  voltouDoPagamento();
  return colecaoServidor();
}

/* Chamada por init(): devolve a coleção da pessoa logada, ou null sem login. */
async function entrarNaConta() {
  if (await detectarServidor()) return entrarNoServidor();
  if (!nuvemConfigurada()) return null;
  await carregarSupabase();
  if (!clienteSupabase()) throw new Error("Biblioteca do Supabase não carregou");
  setSync("Verificando login…");
  const params = new URLSearchParams(hashInicial.slice(1));
  new URLSearchParams(buscaInicial).forEach((v, k) => { if (!params.has(k)) params.set(k, v); });
  let { data: { session } } = await sb.auth.getSession();
  if (params.get("type") === "recovery" && session) session = await pedirLogin("nova");
  if (!session) {
    const erroLink = params.get("error_code") === "otp_expired" ? "Esse link expirou. Peça outro." : "";
    let p = "";
    try { p = sessionStorage.getItem(PREFIXO + "provedor") || ""; } catch (e) { /* sem armazenamento */ }
    const nome = PROVEDORES[p] ? "o " + PROVEDORES[p] : "a conta externa";
    const erroExterno = params.get("error") === "access_denied" ? `A entrada com ${nome} foi cancelada.`
      : params.get("error") ? `Não deu para entrar com ${nome}: ` + (params.get("error_description") || params.get("error")) : "";
    if (erroExterno) history.replaceState(null, "", location.pathname);
    session = await pedirLogin(erroLink ? "esqueci" : "entrar", erroLink || erroExterno);
  }
  try { sessionStorage.removeItem(PREFIXO + "provedor"); } catch (e) { /* sem armazenamento */ }
  usuario = session.user;
  sb.auth.onAuthStateChange(ev => { if (ev === "SIGNED_OUT") location.replace(location.pathname); });
  $("#contaEmail").textContent = $("#cfContaEmail").textContent = usuario.email;
  $("#contaLat").hidden = $("#cfConta").hidden = false;
  $("#fmSenha").hidden = false;
  const dados = lerDocumentos(usuario.id);
  await carregarAssinatura();
  carregarAviso();
  carregarSuporte();
  voltouDoPagamento();
  return colecaoSupabase(usuario.id, dados);
}

/* Sai só depois de gravar o que falta; senão pergunta. */
async function sairDaConta() {
  gravarPendentes();
  await Promise.all(Object.values(chains)).catch(() => {});
  const fim = async () => {
    if (servidorLigado) await api("POST", "/api/auth/sair").catch(() => {});
    else await sb.auth.signOut().catch(() => {});
    location.replace(location.pathname);
  };
  if (dirty.size) confirmar("Sair sem salvar?", "Algumas alterações ainda não foram salvas e serão perdidas.", fim);
  else fim();
}

$("#btnSair").onclick = sairDaConta;
$("#cfSair").onclick = sairDaConta;

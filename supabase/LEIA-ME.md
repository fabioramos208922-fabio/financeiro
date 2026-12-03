# Ligar o login (Supabase)

Com isso, cada pessoa cria a própria conta (e-mail e senha) e vê só o próprio caixa, em qualquer aparelho.

1. Crie uma conta grátis em https://supabase.com e clique em **New project**.
2. No projeto, abra **SQL Editor > New query**, cole todo o arquivo `tabela.sql` e clique em **Run**.
3. Abra **Project Settings > API** e copie:
   - **Project URL** → `SUPABASE_URL` em `js/nuvem-config.js`
   - **anon public** (chave pública) → `SUPABASE_CHAVE` em `js/nuvem-config.js`
   Nunca use a chave `service_role` aqui.
4. Em **Authentication > URL Configuration**, ponha o endereço do site (ex.: `https://SEU-USUARIO.github.io/financeiro/`)
   em **Site URL** e também em **Redirect URLs**. É para onde vão os links de confirmação e de "esqueci a senha".
5. Rode `node testes/versionar.js` e publique.

Opcional: em **Authentication > Sign In / Providers > Email**, desligue **Confirm email** se não quiser
que a pessoa confirme o e-mail antes de entrar.

## Entrar com o Google (opcional, grátis)

Faça depois dos passos acima. No Supabase, abra **Authentication > Sign In / Providers > Google** e copie o
**Callback URL** que aparece lá (algo como `https://SEU-PROJETO.supabase.co/auth/v1/callback`).

1. Entre em https://console.cloud.google.com e crie um projeto (ex.: "Caixa Certo").
2. Abra **APIs e serviços > Tela de consentimento OAuth** (ou **Google Auth Platform**). Escolha **Externo**,
   preencha o nome do app e o seu e-mail, e publique o app (**Publicar app**) para qualquer pessoa conseguir entrar.
3. Abra **Credenciais > Criar credenciais > ID do cliente OAuth**, tipo **Aplicativo da Web**:
   - **Origens JavaScript autorizadas**: `https://SEU-USUARIO.github.io`
   - **URIs de redirecionamento autorizados**: o Callback URL do Supabase
4. Copie o **ID do cliente** e a **Chave secreta do cliente**.
5. Volte ao Supabase, em **Google**: ligue **Enable Sign in with Google**, cole o ID e a chave e salve.
6. Em `js/nuvem-config.js`, mude `SUPABASE_GOOGLE` para `true`, rode `node testes/versionar.js` e publique.

O botão "Continuar com Google" aparece na tela de login. Na primeira vez, a conta é criada sozinha.
Se a pessoa já tinha conta com o mesmo e-mail e senha, o Supabase junta as duas.

## Dados antigos

Quem já usava o app sem login: ao criar a conta no mesmo navegador, o app pergunta se quer levar
os dados que estavam salvos ali.

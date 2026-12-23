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

1. Entre em https://console.cloud.google.com e crie um projeto (ex.: "Alívio").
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

## Cobrança automática no WhatsApp

Todo dia às 9h (horário de Brasília) uma rotina no Supabase olha os valores a receber de cada cliente
e manda a mensagem de cobrança sozinha, mesmo com o site fechado. Faça depois de ligar o login (passos acima).

O que ela manda (as opções ficam em **Configurações > Cobrança automática no WhatsApp**):
- lembrete alguns dias antes de vencer, no dia do vencimento e/ou de tempos em tempos quando atrasa;
- uma mensagem só por cliente, com tudo o que ele deve até aquele dia e a chave Pix, se você colocar;
- atrasados há mais de 30 dias param de receber; contatos marcados com "Não mandar cobrança automática" nunca recebem;
- ninguém recebe duas mensagens no mesmo dia. Os últimos envios aparecem na própria tela.

### 1. Escolha por onde o WhatsApp sai

**Opção A: Z-API (mais simples, usa um número seu)** — https://z-api.io, plano pago (cerca de R$ 100/mês).
1. Crie a conta e uma **instância**, e leia o QR Code com o WhatsApp do número que vai cobrar
   (de preferência um número só da loja, com o WhatsApp Business).
2. Anote o **ID da instância**, o **Token da instância** e, em **Segurança**, o **Client-Token**.

**Opção B: API oficial da Meta (WhatsApp Cloud API)** — cobra por mensagem (alguns centavos), precisa de um número que não esteja no WhatsApp do celular.
1. Em https://developers.facebook.com crie um app do tipo **Empresa** e adicione o produto **WhatsApp**.
2. Cadastre o número e anote o **ID do número de telefone**. Gere um **token permanente** (usuário do sistema no Gerenciador de Negócios).
3. Em **Modelos de mensagem**, crie um modelo chamado `cobranca`, categoria **Utilidade**, idioma **Português (BR)**, com este texto:
   `Olá, {{1}}! Passando para lembrar do valor em aberto com {{2}}: {{3}}. Total: {{4}}. {{5}}. Qualquer dúvida, é só responder. Obrigado!`
   Espere a aprovação da Meta antes de ligar.

### 2. Publique a rotina

Instale o Supabase CLI (https://supabase.com/docs/guides/cli) e, na pasta do projeto, rode:

```
supabase login
supabase link --project-ref SEU-PROJETO
supabase functions deploy cobranca-whatsapp --no-verify-jwt
```

(`--no-verify-jwt` porque quem chama todo dia é o agendador; a rotina confere a senha sozinha.)

Depois guarde os segredos (troque os valores). Invente uma senha longa para o `CRON_SECRET`:

```
supabase secrets set CRON_SECRET=uma-senha-longa-qualquer COBRANCA_EMAILS=seu@email.com
```

Z-API:
```
supabase secrets set WHATSAPP_PROVEDOR=zapi ZAPI_INSTANCIA=... ZAPI_TOKEN=... ZAPI_CLIENT_TOKEN=...
```
Meta:
```
supabase secrets set WHATSAPP_PROVEDOR=meta META_TOKEN=... META_TELEFONE_ID=... META_MODELO=cobranca
```

`COBRANCA_EMAILS` são os e-mails (separados por vírgula) que podem usar a cobrança. Como as mensagens saem
do seu número e da sua conta paga, quem não estiver nessa lista não consegue disparar nada.

### 3. Agende

No **SQL Editor**, abra o arquivo `cobranca.sql`, troque as duas linhas marcadas (o endereço do projeto
e a mesma senha do `CRON_SECRET`) e clique em **Run**.

### 4. Ligue e teste

Entre no site com o e-mail liberado, vá em **Configurações > Cobrança automática no WhatsApp**, mande uma
**mensagem de teste** para o seu número, escolha as opções, marque **Ligar** e salve. A seção **Se fosse hoje**
mostra quem receberia mensagem hoje. Cadastre o WhatsApp dos clientes em **Clientes e fornecedores**.

## Painel Admin e Suporte

No **SQL Editor**, rode nesta ordem (pode repetir sem problema): `assinatura.sql`, `admin.sql`, `suporte.sql` e `ranking.sql`.

- `admin.sql`: ações sobre as contas, aviso para todos e histórico.
- `suporte.sql`: aba **Suporte** para os clientes, caixa de conversas no Admin, anotações internas e equipe do painel.
- `ranking.sql`: ranking das empresas por lucro ou por entradas e o saldo de cada uma. Só administrador vê.

Sem algum deles, o site continua funcionando e só esconde a parte que falta.

# Servidor próprio do Ankorix

Mesmo sistema de segurança do CRM Torrinha, mas em containers separados na mesma VPS:
banco, servidor e site próprios. O CRM e o Ankorix não enxergam o banco um do outro.

```
internet ─► Caddy do CRM (HTTPS, portas 80/443)
              ├─ crm.seudominio      ─► CRM
              └─ app.ankorix.com.br  ─► ankorix-web (site) ─► app (API /api) ─► postgres (rede interna)
```

## O que protege

| Proteção | Como |
|---|---|
| Senha | bcrypt custo 12; senha mínima de 8 caracteres |
| Sessão | cookie `HttpOnly`, `Secure`, `SameSite=Lax`, 8 horas; o JavaScript do site não lê |
| Renovação | cookie de 30 dias, uso único (cada renovação troca o token) |
| Tokens no banco | só o hash SHA-256 (quem ler o banco não consegue entrar) |
| CSRF | token por sessão exigido em toda gravação + conferência da origem |
| Força bruta | 10 logins por IP a cada 15 min; conta trava após 5 senhas erradas (atraso progressivo) |
| Contas | e-mail que não existe responde igual ao de senha errada |
| Papéis | `admin`, `funcionario`, `somente_leitura`, conferidos no servidor |
| Empresas | cada empresa só lê e grava os próprios documentos |
| Assinatura | vencida: o servidor recusa gravações (402), o site continua mostrando tudo |
| Auditoria | login, saída, senha, equipe, pagamentos e ações do admin ficam registrados com IP |
| Cabeçalhos | CSP restrita, HSTS, `X-Frame-Options: DENY`, `nosniff`, sem cache na API |
| Banco | sem porta aberta; rede Docker interna |
| Backup | diário, `pg_dump` criptografado com `age`, cópia externa com `rclone` |

## Testar no PC

```powershell
cd servidor
npm install
npm test                      # precisa do Postgres local na porta 5440
node scripts/dev.js           # abre em http://localhost:3100
```

## Colocar na VPS (junto com o CRM)

1. **DNS:** crie um registro A de `app.ankorix.com.br` para o IP da VPS.
2. **Rede compartilhada** (uma vez): `docker network create borda`
3. **No CRM**, ligue o Caddy dele à rede `borda`:
   - no `docker-compose.prod.yml`, serviço `caddy`, em `networks:` acrescente `- borda`;
   - no fim do arquivo, em `networks:`, acrescente `borda: { external: true }`;
   - no `Caddyfile` do CRM, acrescente:
     ```
     {$ANKORIX_DOMAIN} {
       encode zstd gzip
       reverse_proxy ankorix-web:80
     }
     ```
   - no `.env.production` do CRM: `ANKORIX_DOMAIN=app.ankorix.com.br`. Depois recrie o Caddy do CRM.
4. **Ankorix:** copie o repositório para `/opt/ankorix`, depois:
   ```bash
   cd /opt/ankorix/servidor
   cp .env.exemplo .env.producao && chmod 600 .env.producao   # preencha
   docker compose --env-file .env.producao up -d --build
   ```
5. **Backup:**
   - gere a chave no seu PC com `age-keygen -o ankorix-backup.key` e guarde esse arquivo **fora da VPS**;
   - ponha a linha `public key` em `AGE_RECIPIENT`;
   - ative o timer:
   ```bash
   sudo cp deploy/systemd/ankorix-backup.* /etc/systemd/system/
   sudo systemctl enable --now ankorix-backup.timer
   ```
6. **Trazer as contas do Supabase:** `docker compose --env-file .env.producao run --rm -e SUPABASE_DB_URL=... app node scripts/importar-supabase.js`. Esse comando só mostra o que vai importar; repita com `--gravar` no fim para gravar.
7. **Seu acesso de admin:** `docker compose --env-file .env.producao exec app node scripts/criar-dono.js seu@email.com`
8. **Mercado Pago:** mude a URL do webhook para `https://app.ankorix.com.br/api/webhooks/mercadopago`.

## Restaurar um backup

```bash
age -d -i ankorix-backup.key ankorix-AAAAMMDD-HHMMSS.dump.age > ankorix.dump
pg_restore --clean --no-owner -d "postgresql://..." ankorix.dump
```

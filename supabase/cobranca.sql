-- Caixa Certo: cobrança automática no WhatsApp.
-- Rode depois do tabela.sql: SQL Editor > New query > cole tudo > troque as 2 linhas marcadas > Run.
-- Passo a passo completo em supabase/LEIA-ME.md.

-- 1. Registro das mensagens enviadas (também evita mandar duas vezes no mesmo dia).
create table if not exists public.cobrancas_enviadas (
  id           bigint generated always as identity primary key,
  user_id      uuid        not null references auth.users (id) on delete cascade,
  contato_id   text        not null,
  contato_nome text,
  telefone     text,
  dia          date        not null,
  motivo       text,                       -- antes, hoje ou atrasado
  total        numeric(12,2),
  status       text        not null default 'enviando',   -- enviando, enviada ou erro
  erro         text,
  criado       timestamptz not null default now(),
  unique (user_id, contato_id, dia)
);

-- Cada pessoa só vê o próprio registro. Quem grava é a rotina, com a chave de serviço.
alter table public.cobrancas_enviadas enable row level security;
drop policy if exists "dono lê cobranças" on public.cobrancas_enviadas;
create policy "dono lê cobranças" on public.cobrancas_enviadas for select using (auth.uid() = user_id);

-- 2. Agendamento: todo dia às 9h de Brasília (12h UTC) chama a rotina.
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Guarda o endereço do projeto e a senha da rotina no cofre do Supabase (não ficam no código).
-- TROQUE as duas linhas abaixo antes de rodar (a senha é a mesma do CRON_SECRET).
select vault.create_secret('https://SEU-PROJETO.supabase.co', 'cobranca_url');
select vault.create_secret('TROQUE-POR-UMA-SENHA-LONGA', 'cobranca_segredo');

select cron.unschedule('cobranca-whatsapp') where exists (select 1 from cron.job where jobname = 'cobranca-whatsapp');
select cron.schedule('cobranca-whatsapp', '0 12 * * *', $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'cobranca_url') || '/functions/v1/cobranca-whatsapp',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cobranca_segredo')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
$$);

-- Caixa Certo: tabela dos dados de cada pessoa.
-- Rode uma vez no Supabase: SQL Editor > New query > cole tudo > Run.

create table if not exists public.documentos (
  user_id    uuid        not null references auth.users (id) on delete cascade default auth.uid(),
  id         text        not null,          -- "cfg" ou "m-AAAA-MM"
  dados      jsonb       not null,
  atualizado timestamptz not null default now(),
  primary key (user_id, id)
);

-- Cada pessoa só lê e grava as próprias linhas.
alter table public.documentos enable row level security;

drop policy if exists "dono lê"     on public.documentos;
drop policy if exists "dono grava"  on public.documentos;
drop policy if exists "dono altera" on public.documentos;
drop policy if exists "dono apaga"  on public.documentos;

create policy "dono lê"     on public.documentos for select using (auth.uid() = user_id);
create policy "dono grava"  on public.documentos for insert with check (auth.uid() = user_id);
create policy "dono altera" on public.documentos for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "dono apaga"  on public.documentos for delete using (auth.uid() = user_id);

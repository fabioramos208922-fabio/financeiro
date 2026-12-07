-- Ankorix: assinatura (plano mensal ou anual no Mercado Pago, 7 dias grátis com o cartão já cadastrado) e painel admin.
-- Rode uma vez no Supabase: SQL Editor > New query > cole tudo > Run. Pode rodar de novo sem problema.
-- Precisa da tabela.sql já rodada antes.

-- Quem vê o painel admin. Só funções do banco leem esta tabela.
create table if not exists public.admins (email text primary key);
alter table public.admins enable row level security;

-- Uma linha por conta. Quem muda é o banco (conta nova) e o aviso do Mercado Pago (Edge Function "assinatura").
create table if not exists public.assinaturas (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  email        text,
  plano        text not null default 'teste',    -- teste | mensal | anual | cortesia
  status       text not null default 'teste',    -- teste | ativa | cancelada
  teste_ate    timestamptz not null default now() + interval '7 days',
  pago_ate     timestamptz,                      -- acesso pago vale até aqui
  mp_assinatura text,                            -- id da assinatura no Mercado Pago
  criado       timestamptz not null default now(),
  atualizado   timestamptz not null default now()
);
-- teste_usado: já cadastrou cartão uma vez (os 7 dias grátis não se repetem)
alter table public.assinaturas add column if not exists teste_usado boolean not null default false;
alter table public.assinaturas enable row level security;
drop policy if exists "dono vê a assinatura" on public.assinaturas;
create policy "dono vê a assinatura" on public.assinaturas for select using (auth.uid() = user_id);

create or replace function public.eh_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

-- Admin, ou cartão cadastrado no Mercado Pago (cobre os 7 dias grátis) / pagamento em dia / cortesia.
-- Sem cartão cadastrado não grava nada: a conta nova escolhe o plano antes de usar.
create or replace function public.tem_acesso() returns boolean
language sql stable security definer set search_path = public as $$
  select eh_admin() or exists (
    select 1 from assinaturas a
    where a.user_id = auth.uid() and coalesce(a.pago_ate, '-infinity') > now());
$$;

-- Conta nova: guarda o plano escolhido no cadastro (o cartão é cadastrado em seguida, no Mercado Pago).
create or replace function public.nova_assinatura() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into assinaturas (user_id, email, plano)
  values (new.id, new.email, case when new.raw_user_meta_data ->> 'plano' in ('mensal', 'anual') then new.raw_user_meta_data ->> 'plano' else 'teste' end)
  on conflict (user_id) do nothing;
  return new;
end $$;
drop trigger if exists ao_criar_conta on auth.users;
create trigger ao_criar_conta after insert on auth.users for each row execute function public.nova_assinatura();
-- quem já tinha conta antes desta regra também ganha a linha (e escolhe o plano ao entrar)
insert into assinaturas (user_id, email) select id, email from auth.users on conflict (user_id) do nothing;

-- O caixa: todo mundo lê o próprio, mas só grava, altera e apaga quem tem acesso.
drop policy if exists "dono grava"  on public.documentos;
drop policy if exists "dono altera" on public.documentos;
drop policy if exists "dono apaga"  on public.documentos;
create policy "dono grava"  on public.documentos for insert with check (auth.uid() = user_id and tem_acesso());
create policy "dono altera" on public.documentos for update using (auth.uid() = user_id) with check (auth.uid() = user_id and tem_acesso());
create policy "dono apaga"  on public.documentos for delete using (auth.uid() = user_id and tem_acesso());

-- Painel admin: todas as empresas, com o nome do negócio, último uso e quantos lançamentos.
create or replace function public.painel_admin()
returns table (user_id uuid, email text, empresa text, plano text, status text, teste_ate timestamptz,
               pago_ate timestamptz, criado timestamptz, ultimo_uso timestamptz, lancamentos int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not eh_admin() then raise exception 'sem permissão'; end if;
  return query
  select a.user_id, a.email,
    (select d.dados ->> 'nome' from documentos d where d.user_id = a.user_id and d.id = 'cfg'),
    a.plano, a.status, a.teste_ate, a.pago_ate, a.criado,
    (select max(d.atualizado) from documentos d where d.user_id = a.user_id),
    (select coalesce(sum(jsonb_array_length(coalesce(d.dados -> 'itens', '[]'::jsonb))), 0)::int
       from documentos d where d.user_id = a.user_id and d.id like 'm-%')
  from assinaturas a
  order by a.criado desc;
end $$;

-- Admin libera dias de cortesia (ou estende o pago) para uma empresa.
create or replace function public.admin_liberar(alvo uuid, dias int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not eh_admin() then raise exception 'sem permissão'; end if;
  if dias is null or dias < 1 or dias > 3660 then raise exception 'dias inválidos'; end if;
  update assinaturas
     set pago_ate = greatest(coalesce(pago_ate, now()), now()) + make_interval(days => dias),
         plano = case when status = 'ativa' and plano in ('mensal', 'anual') and coalesce(pago_ate, '-infinity') > now() then plano else 'cortesia' end,
         teste_ate = least(teste_ate, now()),
         status = 'ativa', atualizado = now()
   where user_id = alvo;
end $$;

revoke execute on function public.painel_admin() from anon;
revoke execute on function public.admin_liberar(uuid, int) from anon;

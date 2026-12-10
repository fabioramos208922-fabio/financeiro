-- Alívio: ações do painel Admin (confirmar e-mail, senha provisória, bloquear, mudar vencimento, aviso e histórico).
-- Rode uma vez no Supabase: SQL Editor > New query > cole tudo > Run. Pode rodar de novo sem problema.
-- Precisa da assinatura.sql já rodada antes. Toda função daqui confere eh_admin() e grava no histórico.

-- Histórico do que os administradores fizeram. Só as funções do banco leem e gravam.
create table if not exists public.admin_historico (
  id      bigint generated always as identity primary key,
  quando  timestamptz not null default now(),
  admin   text not null,
  acao    text not null,
  alvo    text,           -- e-mail da conta
  detalhe text
);
alter table public.admin_historico enable row level security;
revoke all on public.admin_historico from anon, authenticated;

-- Aviso que aparece no topo do site para todo mundo. O que vale é o último, até a data dele.
create table if not exists public.avisos (
  id     bigint generated always as identity primary key,
  texto  text not null check (length(texto) between 1 and 300),
  ate    timestamptz not null,
  criado timestamptz not null default now()
);
alter table public.avisos enable row level security;
revoke all on public.avisos from anon, authenticated;

-- Uso interno: confere o admin, acha a conta e protege os outros administradores.
create or replace function public.admin_alvo(alvo uuid, protege boolean) returns text
language plpgsql stable security definer set search_path = '' as $$
declare e text;
begin
  if not public.eh_admin() then raise exception 'sem permissão'; end if;
  select u.email into e from auth.users u where u.id = alvo;
  if e is null then raise exception 'conta não encontrada'; end if;
  if protege and exists (select 1 from public.admins a where lower(a.email) = lower(e)) then
    raise exception 'essa ação não vale para conta de administrador';
  end if;
  return e;
end $$;

create or replace function public.admin_anotar(acao text, alvo text, detalhe text) returns void
language sql security definer set search_path = '' as $$
  insert into public.admin_historico (admin, acao, alvo, detalhe)
  values (coalesce(auth.jwt() ->> 'email', '?'), acao, alvo, detalhe);
$$;

-- O que o painel_admin() não traz: e-mail confirmado, bloqueio, último login e cobrança no Mercado Pago.
create or replace function public.admin_contas()
returns table (user_id uuid, email_confirmado boolean, bloqueada boolean, ultimo_login timestamptz, cobranca boolean, administrador boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'sem permissão'; end if;
  return query
  select u.id, u.email_confirmed_at is not null, coalesce(u.banned_until > now(), false), u.last_sign_in_at,
    coalesce(a.mp_assinatura is not null and a.status = 'ativa' and a.plano in ('mensal', 'anual'), false),
    exists (select 1 from public.admins x where lower(x.email) = lower(u.email))
  from auth.users u left join public.assinaturas a on a.user_id = u.id;
end $$;

create or replace function public.admin_confirmar_email(alvo uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e text := public.admin_alvo(alvo, false);
begin
  update auth.users set email_confirmed_at = now(), confirmation_token = '', updated_at = now()
   where id = alvo and email_confirmed_at is null;
  if not found then raise exception 'esse e-mail já está confirmado'; end if;
  perform public.admin_anotar('Confirmou o e-mail', e, null);
end $$;

-- Para quem esqueceu a senha e não recebe e-mail. Derruba os aparelhos que estavam conectados.
create or replace function public.admin_senha_provisoria(alvo uuid, senha text) returns void
language plpgsql security definer set search_path = '' as $$
declare e text := public.admin_alvo(alvo, true);
begin
  if senha is null or length(senha) < 10 or length(senha) > 72 then raise exception 'senha precisa ter de 10 a 72 caracteres'; end if;
  update auth.users set encrypted_password = extensions.crypt(senha, extensions.gen_salt('bf', 10)),
         recovery_token = '', updated_at = now() where id = alvo;
  delete from auth.sessions where user_id = alvo;
  perform public.admin_anotar('Criou senha provisória', e, null);
end $$;

create or replace function public.admin_bloquear(alvo uuid, bloquear boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare e text := public.admin_alvo(alvo, true);
begin
  if bloquear is null then raise exception 'escolha bloquear ou desbloquear'; end if;
  update auth.users set banned_until = case when bloquear then now() + interval '100 years' end, updated_at = now() where id = alvo;
  if bloquear then delete from auth.sessions where user_id = alvo; end if;
  perform public.admin_anotar(case when bloquear then 'Bloqueou a conta' else 'Desbloqueou a conta' end, e, null);
end $$;

-- Troca o vencimento: vale até o fim do dia escolhido (horário de Brasília). Sem data: encerra agora.
create or replace function public.admin_vencimento(alvo uuid, ate date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  e text := public.admin_alvo(alvo, false);
  fim timestamptz := case when ate is null then now() else (ate + 1)::timestamp at time zone 'America/Sao_Paulo' - interval '1 second' end;
begin
  if ate is not null and (fim < now() or ate > current_date + 3660) then raise exception 'escolha uma data de hoje até 10 anos'; end if;
  if exists (select 1 from public.assinaturas a where a.user_id = alvo and a.mp_assinatura is not null
             and a.status = 'ativa' and a.plano in ('mensal', 'anual')) then
    raise exception 'essa conta é cobrada pelo Mercado Pago: cancele a assinatura antes de mudar o vencimento';
  end if;
  update public.assinaturas set pago_ate = fim, plano = 'cortesia', status = 'ativa',
         teste_ate = least(teste_ate, now()), atualizado = now() where user_id = alvo;
  if not found then raise exception 'conta sem assinatura'; end if;
  perform public.admin_anotar(case when ate is null then 'Encerrou o acesso' else 'Mudou o vencimento' end, e,
    case when ate is not null then 'até ' || to_char(ate, 'DD/MM/YYYY') end);
end $$;

-- Igual ao admin_liberar, anotando no histórico.
create or replace function public.admin_liberar_dias(alvo uuid, dias int) returns void
language plpgsql security definer set search_path = '' as $$
declare e text := public.admin_alvo(alvo, false);
begin
  perform public.admin_liberar(alvo, dias);
  perform public.admin_anotar('Liberou dias', e, dias || case when dias = 1 then ' dia' else ' dias' end);
end $$;

-- Publica o aviso para todos; texto vazio tira o que está no ar.
create or replace function public.admin_avisar(texto text, ate date) returns void
language plpgsql security definer set search_path = '' as $$
declare t text := trim(coalesce(texto, ''));
begin
  if not public.eh_admin() then raise exception 'sem permissão'; end if;
  if t <> '' and (length(t) > 300 or ate is null or ate < (now() at time zone 'America/Sao_Paulo')::date) then
    raise exception 'escreva até 300 letras e escolha uma data de hoje em diante';
  end if;
  update public.avisos a set ate = now() where a.ate > now();
  if t = '' then
    perform public.admin_anotar('Tirou o aviso do ar', null, null);
  else
    insert into public.avisos (texto, ate) values (t, (admin_avisar.ate + 1)::timestamp at time zone 'America/Sao_Paulo' - interval '1 second');
    perform public.admin_anotar('Publicou um aviso', null, t);
  end if;
end $$;

create or replace function public.aviso_atual() returns table (id bigint, texto text, ate timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.id, a.texto, a.ate from public.avisos a where a.ate > now() order by a.id desc limit 1;
$$;

create or replace function public.admin_ver_historico()
returns table (quando timestamptz, admin text, acao text, alvo text, detalhe text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'sem permissão'; end if;
  return query select h.quando, h.admin, h.acao, h.alvo, h.detalhe from public.admin_historico h order by h.id desc limit 50;
end $$;

-- Ninguém sem login chama nada; as duas de uso interno não são chamadas nem por quem tem login.
revoke execute on function public.admin_alvo(uuid, boolean), public.admin_anotar(text, text, text) from public, anon, authenticated;
revoke execute on function public.admin_contas(), public.admin_confirmar_email(uuid), public.admin_senha_provisoria(uuid, text),
  public.admin_bloquear(uuid, boolean), public.admin_vencimento(uuid, date), public.admin_liberar_dias(uuid, int),
  public.admin_avisar(text, date), public.aviso_atual(), public.admin_ver_historico() from public, anon;
grant execute on function public.admin_contas(), public.admin_confirmar_email(uuid), public.admin_senha_provisoria(uuid, text),
  public.admin_bloquear(uuid, boolean), public.admin_vencimento(uuid, date), public.admin_liberar_dias(uuid, int),
  public.admin_avisar(text, date), public.aviso_atual(), public.admin_ver_historico() to authenticated;

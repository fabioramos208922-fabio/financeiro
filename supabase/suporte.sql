-- Alívio: central de suporte (cliente fala com o administrador), anotações internas e equipe do painel Admin.
-- Rode uma vez no Supabase: SQL Editor > New query > cole tudo > Run. Pode rodar de novo sem problema.
-- Precisa da assinatura.sql e da admin.sql já rodadas antes. As tabelas só são lidas e gravadas pelas funções daqui.

create table if not exists public.suporte_chamados (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  assunto      text not null check (length(assunto) between 1 and 120),
  status       text not null default 'aberto' check (status in ('aberto', 'respondido', 'resolvido')), -- aberto = espera o admin
  lido_cliente timestamptz not null default now(),
  criado       timestamptz not null default now(),
  atualizado   timestamptz not null default now()
);
create index if not exists suporte_chamados_dono on public.suporte_chamados (user_id);
create table if not exists public.suporte_mensagens (
  id       bigint generated always as identity primary key,
  chamado  bigint not null references public.suporte_chamados (id) on delete cascade,
  de_admin boolean not null,
  autor    text,
  texto    text not null check (length(texto) between 1 and 2000),
  criado   timestamptz not null default now()
);
create index if not exists suporte_mensagens_chamado on public.suporte_mensagens (chamado);
-- O que o administrador anota sobre uma conta. O cliente nunca vê.
create table if not exists public.admin_notas (
  user_id uuid primary key references auth.users (id) on delete cascade,
  texto   text not null check (length(texto) <= 4000),
  quando  timestamptz not null default now()
);
alter table public.suporte_chamados enable row level security;
alter table public.suporte_mensagens enable row level security;
alter table public.admin_notas enable row level security;
revoke all on public.suporte_chamados, public.suporte_mensagens, public.admin_notas from anon, authenticated;

/* ---------- cliente ---------- */
-- Meus chamados com a conversa. Não mostra qual administrador respondeu.
create or replace function public.suporte_meus()
returns table (id bigint, assunto text, status text, criado timestamptz, atualizado timestamptz, nao_lida boolean, mensagens jsonb)
language sql stable security definer set search_path = '' as $$
  select c.id, c.assunto, c.status, c.criado, c.atualizado,
    exists (select 1 from public.suporte_mensagens m where m.chamado = c.id and m.de_admin and m.criado > c.lido_cliente),
    (select coalesce(jsonb_agg(jsonb_build_object('de_admin', m.de_admin, 'texto', m.texto, 'criado', m.criado) order by m.id), '[]'::jsonb)
       from public.suporte_mensagens m where m.chamado = c.id)
  from public.suporte_chamados c where c.user_id = auth.uid() order by c.atualizado desc limit 50;
$$;

-- Uso interno: texto válido e no máximo 30 mensagens por hora.
create or replace function public.suporte_conferir(texto text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare t text := trim(coalesce(texto, ''));
begin
  if auth.uid() is null then raise exception 'entre na sua conta'; end if;
  if length(t) < 1 or length(t) > 2000 then raise exception 'escreva de 1 a 2000 letras'; end if;
  if (select count(*) from public.suporte_mensagens m join public.suporte_chamados c on c.id = m.chamado
      where c.user_id = auth.uid() and not m.de_admin and m.criado > now() - interval '1 hour') >= 30 then
    raise exception 'muitas mensagens em pouco tempo: espere um pouco';
  end if;
  return t;
end $$;

create or replace function public.suporte_abrir(assunto text, texto text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare t text := public.suporte_conferir(texto); a text := trim(coalesce(assunto, '')); novo bigint;
begin
  if length(a) < 1 or length(a) > 120 then raise exception 'escreva o assunto (até 120 letras)'; end if;
  if (select count(*) from public.suporte_chamados c where c.user_id = auth.uid() and c.status <> 'resolvido') >= 10 then
    raise exception 'você já tem 10 conversas abertas: continue em uma delas';
  end if;
  insert into public.suporte_chamados (user_id, assunto) values (auth.uid(), a) returning id into novo;
  insert into public.suporte_mensagens (chamado, de_admin, texto) values (novo, false, t);
  return novo;
end $$;

-- Responder um chamado resolvido abre ele de novo.
create or replace function public.suporte_responder(chamado bigint, texto text) returns void
language plpgsql security definer set search_path = '' as $$
declare t text := public.suporte_conferir(texto);
begin
  update public.suporte_chamados c set status = 'aberto', atualizado = now(), lido_cliente = now()
   where c.id = suporte_responder.chamado and c.user_id = auth.uid();
  if not found then raise exception 'conversa não encontrada'; end if;
  insert into public.suporte_mensagens (chamado, de_admin, texto) values (suporte_responder.chamado, false, t);
end $$;

create or replace function public.suporte_lido(chamado bigint) returns void
language sql security definer set search_path = '' as $$
  update public.suporte_chamados c set lido_cliente = now() where c.id = suporte_lido.chamado and c.user_id = auth.uid();
$$;

/* ---------- administrador ---------- */
create or replace function public.admin_suporte()
returns table (id bigint, user_id uuid, email text, empresa text, assunto text, status text, criado timestamptz,
               atualizado timestamptz, ultima text, ultima_admin boolean, mensagens int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'sem permissão'; end if;
  return query
  select c.id, c.user_id, u.email::text,
    (select d.dados ->> 'nome' from public.documentos d where d.user_id = c.user_id and d.id = 'cfg'),
    c.assunto, c.status, c.criado, c.atualizado, left(m.texto, 140), m.de_admin,
    (select count(*)::int from public.suporte_mensagens x where x.chamado = c.id)
  from public.suporte_chamados c join auth.users u on u.id = c.user_id
  left join lateral (select * from public.suporte_mensagens y where y.chamado = c.id order by y.id desc limit 1) m on true
  order by (c.status = 'aberto') desc, c.atualizado desc limit 300;
end $$;

create or replace function public.admin_suporte_conversa(chamado bigint)
returns table (de_admin boolean, autor text, texto text, criado timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'sem permissão'; end if;
  return query select m.de_admin, m.autor, m.texto, m.criado from public.suporte_mensagens m
   where m.chamado = admin_suporte_conversa.chamado order by m.id;
end $$;

create or replace function public.admin_suporte_responder(chamado bigint, texto text, resolver boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare t text := trim(coalesce(texto, ''));
begin
  if not public.eh_admin() then raise exception 'sem permissão'; end if;
  if length(t) < 1 or length(t) > 2000 then raise exception 'escreva de 1 a 2000 letras'; end if;
  update public.suporte_chamados c set status = case when resolver then 'resolvido' else 'respondido' end, atualizado = now()
   where c.id = admin_suporte_responder.chamado;
  if not found then raise exception 'conversa não encontrada'; end if;
  insert into public.suporte_mensagens (chamado, de_admin, autor, texto)
  values (admin_suporte_responder.chamado, true, auth.jwt() ->> 'email', t);
end $$;

create or replace function public.admin_suporte_status(chamado bigint, novo text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'sem permissão'; end if;
  if novo is null or novo not in ('aberto', 'resolvido') then raise exception 'situação inválida'; end if;
  update public.suporte_chamados c set status = novo, atualizado = now() where c.id = admin_suporte_status.chamado;
  if not found then raise exception 'conversa não encontrada'; end if;
end $$;

-- O administrador começa a conversa com uma empresa.
create or replace function public.admin_suporte_abrir(alvo uuid, assunto text, texto text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare e text := public.admin_alvo(alvo, false); a text := trim(coalesce(assunto, '')); t text := trim(coalesce(texto, '')); novo bigint;
begin
  if length(a) < 1 or length(a) > 120 or length(t) < 1 or length(t) > 2000 then raise exception 'escreva o assunto e a mensagem'; end if;
  insert into public.suporte_chamados (user_id, assunto, status, lido_cliente) values (alvo, a, 'respondido', now() - interval '1 second') returning id into novo;
  insert into public.suporte_mensagens (chamado, de_admin, autor, texto) values (novo, true, auth.jwt() ->> 'email', t);
  perform public.admin_anotar('Mandou mensagem', e, a);
  return novo;
end $$;

create or replace function public.admin_nota(alvo uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_alvo(alvo, false);
  return (select n.texto from public.admin_notas n where n.user_id = alvo);
end $$;

create or replace function public.admin_nota_salvar(alvo uuid, texto text) returns void
language plpgsql security definer set search_path = '' as $$
declare t text := trim(coalesce(texto, ''));
begin
  perform public.admin_alvo(alvo, false);
  if length(t) > 4000 then raise exception 'a anotação passou de 4000 letras'; end if;
  if t = '' then delete from public.admin_notas n where n.user_id = alvo;
  else insert into public.admin_notas (user_id, texto) values (alvo, t)
    on conflict (user_id) do update set texto = excluded.texto, quando = now();
  end if;
end $$;

-- Quem tem acesso ao painel Admin.
create or replace function public.admin_equipe()
returns table (email text, voce boolean, ultimo_login timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'sem permissão'; end if;
  return query select a.email, lower(a.email) = lower(auth.jwt() ->> 'email'),
    (select u.last_sign_in_at from auth.users u where lower(u.email) = lower(a.email) limit 1)
  from public.admins a order by 1;
end $$;

-- Só entra quem já tem conta com e-mail confirmado. Ninguém tira a si mesmo, então sempre sobra um administrador.
create or replace function public.admin_equipe_mudar(quem text, entrar boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare q text := lower(trim(coalesce(quem, '')));
begin
  if not public.eh_admin() then raise exception 'sem permissão'; end if;
  if entrar is null then raise exception 'escolha adicionar ou tirar'; end if;
  if entrar then
    if not exists (select 1 from auth.users u where lower(u.email) = q and u.email_confirmed_at is not null) then
      raise exception 'essa pessoa precisa criar a conta no Alívio e confirmar o e-mail antes';
    end if;
    if exists (select 1 from public.admins a where lower(a.email) = q) then raise exception 'essa pessoa já é administradora'; end if;
    insert into public.admins (email) values (q);
    perform public.admin_anotar('Adicionou administrador', q, null);
  else
    if q = lower(auth.jwt() ->> 'email') then raise exception 'você não pode tirar a si mesmo'; end if;
    delete from public.admins a where lower(a.email) = q;
    if not found then raise exception 'administrador não encontrado'; end if;
    perform public.admin_anotar('Tirou administrador', q, null);
  end if;
end $$;

revoke execute on function public.suporte_conferir(text) from public, anon, authenticated;
revoke execute on function public.suporte_meus(), public.suporte_abrir(text, text), public.suporte_responder(bigint, text), public.suporte_lido(bigint),
  public.admin_suporte(), public.admin_suporte_conversa(bigint), public.admin_suporte_responder(bigint, text, boolean),
  public.admin_suporte_status(bigint, text), public.admin_suporte_abrir(uuid, text, text), public.admin_nota(uuid),
  public.admin_nota_salvar(uuid, text), public.admin_equipe(), public.admin_equipe_mudar(text, boolean) from public, anon;
grant execute on function public.suporte_meus(), public.suporte_abrir(text, text), public.suporte_responder(bigint, text), public.suporte_lido(bigint),
  public.admin_suporte(), public.admin_suporte_conversa(bigint), public.admin_suporte_responder(bigint, text, boolean),
  public.admin_suporte_status(bigint, text), public.admin_suporte_abrir(uuid, text, text), public.admin_nota(uuid),
  public.admin_nota_salvar(uuid, text), public.admin_equipe(), public.admin_equipe_mudar(text, boolean) to authenticated;

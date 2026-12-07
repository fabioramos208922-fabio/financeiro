-- Alívio: chaves de integração (MCP) para outros sistemas LEREM o caixa de uma conta (ex.: o CRM).
-- Rode uma vez no Supabase: SQL Editor > New query > cole tudo > Run. Pode rodar de novo sem problema.
-- Precisa da tabela.sql já rodada antes.
--
-- Como funciona:
-- * A pessoa logada gera uma chave em Configurações > Integrações. A chave aparece UMA vez;
--   o banco guarda só o resumo (SHA-256), nunca a chave.
-- * A função "mcp" (supabase/functions/mcp) recebe a chave e chama ler_dados_integracao,
--   que devolve só os documentos daquela conta. Não existe função de escrita: a chave só lê.
-- * Revogar a chave corta o acesso na hora.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.chaves_integracao (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  nome       text not null,
  resumo     text not null unique,   -- sha256 da chave, em hexadecimal
  final      text not null,          -- últimos 4 caracteres, só para reconhecer a chave na tela
  criada     timestamptz not null default now(),
  ultimo_uso timestamptz,
  revogada   timestamptz
);
create index if not exists chaves_integracao_user on public.chaves_integracao (user_id);
alter table public.chaves_integracao enable row level security;
-- Ninguém lê a tabela direto: só pelas funções abaixo.
revoke all on public.chaves_integracao from anon, authenticated;

-- Gera uma chave nova para a conta logada e devolve a chave (só desta vez).
create or replace function public.gerar_chave_integracao(nome text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare chave text; limpo text := left(btrim(coalesce(nome, '')), 60);
begin
  if auth.uid() is null then raise exception 'entre na sua conta'; end if;
  if limpo = '' then limpo := 'Integração'; end if;
  if (select count(*) from chaves_integracao where user_id = auth.uid() and revogada is null) >= 5 then
    raise exception 'limite de 5 chaves ativas: revogue uma antes';
  end if;
  chave := 'alv_' || encode(gen_random_bytes(24), 'hex');
  insert into chaves_integracao (user_id, nome, resumo, final)
  values (auth.uid(), limpo, encode(digest(chave, 'sha256'), 'hex'), right(chave, 4));
  return chave;
end $$;

-- Chaves da conta logada (sem o resumo).
create or replace function public.minhas_chaves_integracao()
returns table (id uuid, nome text, final text, criada timestamptz, ultimo_uso timestamptz, revogada timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.nome, c.final, c.criada, c.ultimo_uso, c.revogada
  from chaves_integracao c where c.user_id = auth.uid() order by c.criada desc;
$$;

create or replace function public.revogar_chave_integracao(alvo uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'entre na sua conta'; end if;
  update chaves_integracao set revogada = now() where id = alvo and user_id = auth.uid() and revogada is null;
end $$;

-- Usada pela função "mcp": chave válida -> documentos daquela conta (somente leitura).
-- Chave errada ou revogada -> nenhuma linha. Só o service_role (a Edge Function) pode chamar.
create or replace function public.ler_dados_integracao(chave text)
returns table (id text, dados jsonb)
language plpgsql security definer set search_path = public, extensions as $$
declare dono uuid;
begin
  if chave is null or chave !~ '^alv_[0-9a-f]{48}$' then return; end if;
  update chaves_integracao c set ultimo_uso = now()
   where c.resumo = encode(digest(chave, 'sha256'), 'hex') and c.revogada is null
   returning c.user_id into dono;
  if dono is null then return; end if;
  -- a linha "_conta" avisa que a chave vale, mesmo numa conta ainda sem lançamentos
  return query select '_conta'::text, '{}'::jsonb
    union all select d.id, d.dados from documentos d where d.user_id = dono;
end $$;

revoke execute on function public.gerar_chave_integracao(text) from public, anon;
revoke execute on function public.minhas_chaves_integracao() from public, anon;
revoke execute on function public.revogar_chave_integracao(uuid) from public, anon;
revoke execute on function public.ler_dados_integracao(text) from public, anon, authenticated;
grant execute on function public.gerar_chave_integracao(text) to authenticated;
grant execute on function public.minhas_chaves_integracao() to authenticated;
grant execute on function public.revogar_chave_integracao(uuid) to authenticated;
grant execute on function public.ler_dados_integracao(text) to service_role;

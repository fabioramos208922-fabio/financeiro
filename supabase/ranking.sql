-- Alívio: ranking das empresas no painel Admin.
-- Rode uma vez no Supabase: SQL Editor > New query > cole tudo > Run. Pode rodar de novo sem problema.
-- Precisa da tabela.sql e da assinatura.sql já rodadas antes.
-- admin_ranking devolve só a posição; os valores saem apenas em admin_saldos. As duas só respondem a administrador.

-- periodo: 'mes' (este mês), 'ano' (este ano) ou 'tudo'. por: 'lucro' (entradas - saídas) ou 'entradas'.
-- Conta só o que já foi recebido ou pago até hoje; conta prevista fica de fora.
-- antes = posição no fim do mês passado (em 'mes', a posição no mês passado); null = não estava no ranking.
create or replace function public.admin_ranking(periodo text default 'tudo', por text default 'lucro')
returns table (posicao int, user_id uuid, antes int, positivo boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  hoje  date := (now() at time zone 'America/Sao_Paulo')::date;
  mes   text := to_char(hoje, 'YYYY-MM-01');
  ate   text := to_char(hoje, 'YYYY-MM-DD');
  de    text;
  de_antes text;
begin
  if not public.eh_admin() then raise exception 'sem permissão'; end if;
  if periodo is null or periodo not in ('mes', 'ano', 'tudo') or por is null or por not in ('lucro', 'entradas') then
    raise exception 'opção inválida';
  end if;
  de := case periodo when 'mes' then mes when 'ano' then to_char(hoje, 'YYYY-01-01') else '' end;
  de_antes := case periodo when 'mes' then to_char(hoje - interval '1 month', 'YYYY-MM-01') else de end;
  return query
  with itens as (
    select d.user_id as dono, i ->> 'data' as dia,
      case when i ->> 'tipo' = 'entrada' then 1 when por = 'lucro' then -1 else 0 end
        * case when jsonb_typeof(i -> 'valor') = 'number' then (i ->> 'valor')::numeric else 0 end as v
    from public.documentos d
    join public.assinaturas a on a.user_id = d.user_id
    cross join lateral jsonb_array_elements(case when jsonb_typeof(d.dados -> 'itens') = 'array' then d.dados -> 'itens' else '[]'::jsonb end) i
    where d.id like 'm-%' and i ->> 'status' = 'realizado' and i ->> 'data' <= ate
  ), agora as (
    select x.dono, sum(x.v) as total, rank() over (order by sum(x.v) desc)::int as pos from itens x where x.dia >= de group by x.dono
  ), passado as (
    select x.dono, rank() over (order by sum(x.v) desc)::int as pos from itens x where x.dia >= de_antes and x.dia < mes group by x.dono
  )
  select g.pos, g.dono, p.pos, g.total > 0 from agora g left join passado p on p.dono = g.dono order by g.pos, g.dono;
end $$;

-- Saldo de hoje de cada empresa, com a mesma conta da tela Hoje (saldoRealizado e inicioDoSaldo em js/dominio/calculos.js):
-- saldo inicial + o que já entrou - o que já saiu desde a data do saldo. Quem nunca informou o saldo conta tudo o que lançou.
create or replace function public.admin_saldos()
returns table (user_id uuid, saldo numeric)
language plpgsql stable security definer set search_path = '' as $$
declare ate text := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD');
begin
  if not public.eh_admin() then raise exception 'sem permissão'; end if;
  return query
  with contas as (
    select c.user_id as dono, c.dados ->> 'saldoData' as desde, coalesce(c.dados -> 'saldoDefinido' = 'true'::jsonb, false) as definido,
      case when jsonb_typeof(c.dados -> 'saldoInicial') = 'number' then (c.dados ->> 'saldoInicial')::numeric else 0 end as inicial
    from public.documentos c join public.assinaturas a on a.user_id = c.user_id where c.id = 'cfg'
  )
  select k.dono, round(k.inicial + coalesce((
    select sum(case when i ->> 'tipo' = 'entrada' then 1 else -1 end * case when jsonb_typeof(i -> 'valor') = 'number' then (i ->> 'valor')::numeric else 0 end)
    from public.documentos d
    cross join lateral jsonb_array_elements(case when jsonb_typeof(d.dados -> 'itens') = 'array' then d.dados -> 'itens' else '[]'::jsonb end) i
    where d.user_id = k.dono and d.id like 'm-%' and i ->> 'status' = 'realizado' and i ->> 'data' <= ate
      and ((not k.definido and k.inicial = 0) or i ->> 'data' >= k.desde)), 0), 2)
  from contas k;
end $$;

revoke execute on function public.admin_ranking(text, text), public.admin_saldos() from public, anon;
grant execute on function public.admin_ranking(text, text), public.admin_saldos() to authenticated;

-- Ankorix: banco próprio (PostgreSQL 16+). Aplicado por scripts/migrar.js, uma vez só.
-- Mesmo desenho de segurança do CRM: senha com bcrypt, sessão e renovação guardadas
-- só como hash SHA-256, CSRF por sessão, papéis por empresa e trilha de auditoria.

create extension if not exists pgcrypto;

-- Cada cliente do Ankorix é uma empresa. Os dados ficam presos a ela, não à pessoa.
create table empresas (
  id         uuid primary key default gen_random_uuid(),
  nome       text not null default 'Meu negócio',
  ativa      boolean not null default true,
  criado     timestamptz not null default now()
);

-- papel dentro da empresa: admin (dono), funcionario (lança) ou somente_leitura.
-- dono_sistema: quem vê o painel admin do Ankorix (todas as empresas).
create table usuarios (
  id               uuid primary key default gen_random_uuid(),
  empresa_id       uuid not null references empresas (id) on delete cascade,
  nome             text,
  email            text not null unique check (email = lower(email)),
  senha_hash       text,
  papel            text not null default 'admin' check (papel in ('admin', 'funcionario', 'somente_leitura')),
  dono_sistema     boolean not null default false,
  ativo            boolean not null default true,
  email_confirmado timestamptz,
  criado           timestamptz not null default now(),
  atualizado       timestamptz not null default now()
);
create index usuarios_empresa_idx on usuarios (empresa_id);

create table sessoes (
  id          uuid primary key default gen_random_uuid(),
  usuario_id  uuid not null references usuarios (id) on delete cascade,
  token_hash  text not null unique,
  csrf_hash   text not null,
  expira      timestamptz not null,
  criado      timestamptz not null default now()
);
create index sessoes_usuario_idx on sessoes (usuario_id);
create index sessoes_expira_idx on sessoes (expira);

create table renovacoes (
  id          uuid primary key default gen_random_uuid(),
  usuario_id  uuid not null references usuarios (id) on delete cascade,
  token_hash  text not null unique,
  expira      timestamptz not null,
  revogado    timestamptz,
  criado      timestamptz not null default now()
);
create index renovacoes_usuario_idx on renovacoes (usuario_id);

-- Links mandados por e-mail: confirmar a conta, criar senha nova, aceitar convite.
create table links_email (
  id          uuid primary key default gen_random_uuid(),
  usuario_id  uuid not null references usuarios (id) on delete cascade,
  tipo        text not null check (tipo in ('confirmar', 'senha', 'convite')),
  token_hash  text not null unique,
  expira      timestamptz not null,
  usado       timestamptz,
  criado      timestamptz not null default now()
);

-- O caixa: a configuração ("cfg") e um documento por mês ("m-AAAA-MM"), como no app.
create table documentos (
  empresa_id  uuid not null references empresas (id) on delete cascade,
  id          text not null check (id ~ '^(cfg|m-[0-9]{4}-[0-9]{2})$'),
  dados       jsonb not null,
  versao      integer not null default 1,
  atualizado  timestamptz not null default now(),
  primary key (empresa_id, id)
);

create table assinaturas (
  empresa_id    uuid primary key references empresas (id) on delete cascade,
  plano         text not null default 'teste' check (plano in ('teste', 'mensal', 'anual', 'cortesia')),
  status        text not null default 'teste' check (status in ('teste', 'ativa', 'cancelada')),
  teste_ate     timestamptz not null default now() + interval '7 days',
  pago_ate      timestamptz,
  mp_assinatura text,
  criado        timestamptz not null default now(),
  atualizado    timestamptz not null default now()
);

create table auditoria (
  id          bigserial primary key,
  empresa_id  uuid references empresas (id) on delete set null,
  usuario_id  uuid references usuarios (id) on delete set null,
  acao        text not null,
  entidade    text,
  entidade_id text,
  detalhes    jsonb,
  ip          text,
  criado      timestamptz not null default now()
);
create index auditoria_empresa_idx on auditoria (empresa_id, criado desc);
create index auditoria_usuario_idx on auditoria (usuario_id, criado desc);

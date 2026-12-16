begin;

create table if not exists public.osa_enderecos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default grupo_bv.empresa_ativa() references public.empresas(id),
  loja text not null check (loja = upper(btrim(loja)) and char_length(loja) between 1 and 80),
  codigo text not null check (codigo ~ '^[A-Z0-9][A-Z0-9-]{0,39}$'),
  area text not null check (char_length(btrim(area)) between 1 and 120),
  ambiente text not null check (ambiente in ('venda','deposito')),
  tipo text not null check (tipo in ('Gôndola','Rack','Ponta','Palete','Ilha','Expositor','Refrigerador','Outro')),
  corredor text, lado text, estrutura text not null check (btrim(estrutura) <> ''),
  posicao text, referencia text, ativo boolean not null default true,
  unique (empresa_id, id), unique (empresa_id, loja, codigo)
);

create table if not exists public.osa_mix (
  empresa_id uuid not null default grupo_bv.empresa_ativa(),
  endereco_id uuid not null,
  produto_id uuid not null references public.produtos(id),
  ordem integer not null default 1 check (ordem > 0),
  minimo numeric check (minimo >= 0 and minimo < 1e12),
  exposicao text not null default 'principal' check (exposicao in ('principal','extra')),
  inicio date, fim date,
  ativo boolean not null default true,
  primary key (empresa_id, endereco_id, produto_id),
  foreign key (empresa_id, endereco_id) references public.osa_enderecos(empresa_id,id),
  check (fim is null or inicio is null or fim >= inicio)
);

create table if not exists public.osa_posicoes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id),
  loja text not null,
  referencia timestamptz not null check (isfinite(referencia)),
  arquivo text not null,
  total_esperado integer not null check (total_esperado between 1 and 100000),
  autor uuid not null,
  criado_em timestamptz not null default now(),
  publicado_em timestamptz,
  unique (empresa_id,id)
);
create unique index if not exists osa_posicoes_publicadas on public.osa_posicoes (empresa_id,loja,referencia) where publicado_em is not null;

create table if not exists public.osa_saldos (
  empresa_id uuid not null,
  posicao_id uuid not null,
  produto_id uuid not null references public.produtos(id),
  local text not null default '',
  saldo numeric not null check (abs(saldo) < 1e12),
  primary key (empresa_id,posicao_id,produto_id,local),
  foreign key (empresa_id,posicao_id) references public.osa_posicoes(empresa_id,id) on delete cascade
);

commit;

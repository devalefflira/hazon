begin;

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

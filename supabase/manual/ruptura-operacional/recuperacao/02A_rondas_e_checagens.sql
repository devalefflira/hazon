begin;

create table if not exists public.osa_rondas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null,
  endereco_id uuid not null,
  loja text not null,
  endereco_codigo text not null,
  endereco_area text not null,
  autor uuid not null,
  criado_em timestamptz not null default now(),
  concluido_em timestamptz,
  unique (empresa_id,id),
  foreign key (empresa_id,endereco_id) references public.osa_enderecos(empresa_id,id)
);
create unique index if not exists osa_ronda_aberta on public.osa_rondas (empresa_id,endereco_id) where concluido_em is null;
create index if not exists osa_ronda_periodo on public.osa_rondas (empresa_id,loja,criado_em desc);

create table if not exists public.osa_checagens (
  empresa_id uuid not null,
  ronda_id uuid not null,
  produto_id uuid not null references public.produtos(id),
  codigo text not null, descricao text not null, unidade text,
  esperado boolean not null default true,
  ordem integer not null default 1,
  minimo numeric, exposicao text,
  resultado text check (resultado in ('disponivel','baixo','vazio','fora_local','fora_mix')),
  quantidade numeric check (quantidade >= 0 and quantidade < 1e12),
  verificado_em timestamptz, verificado_por uuid,
  primary key (empresa_id,ronda_id,produto_id),
  foreign key (empresa_id,ronda_id) references public.osa_rondas(empresa_id,id),
  check (resultado is null or (esperado and resultado <> 'fora_mix') or (not esperado and resultado = 'fora_mix'))
);

commit;

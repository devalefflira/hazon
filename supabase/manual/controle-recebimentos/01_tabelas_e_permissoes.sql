begin;

create table if not exists public.doca_agendamentos (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity unique,
  empresa_id uuid not null references public.empresas(id),
  criado_por uuid not null,
  responsavel text not null,
  criado_em timestamptz not null default now(),
  cnpj text not null check (cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$'),
  razao_social text not null check (char_length(btrim(razao_social)) between 1 and 200),
  numero_nota text not null check (numero_nota ~ '^[0-9]{1,9}$'),
  emissao_nota date not null,
  placa text check (placa ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'),
  motorista text check (char_length(motorista) <= 120),
  chegada_prevista timestamp not null,
  ordem_fila numeric not null,
  status text not null default 'fila' check (status in ('fila','andamento','pausado','finalizado','cancelado')),
  revisao integer not null default 0,
  iniciado_em timestamptz,
  encerrado_em timestamptz,
  motivo_status text,
  unique (empresa_id, id)
);

create index if not exists doca_agendamentos_empresa_status_chegada_idx
  on public.doca_agendamentos (empresa_id, status, chegada_prevista, id);
create index if not exists doca_agendamentos_fila_idx
  on public.doca_agendamentos (empresa_id, (chegada_prevista::date), ordem_fila, criado_em, id)
  where status = 'fila';

create table if not exists public.doca_eventos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null,
  agendamento_id uuid not null,
  criado_em timestamptz not null default now(),
  usuario_id uuid not null,
  responsavel text not null,
  acao text not null check (acao in ('agendar','mover','iniciar','pausar','retomar','finalizar','cancelar')),
  motivo text,
  posicao_anterior integer,
  posicao_nova integer,
  foreign key (empresa_id, agendamento_id) references public.doca_agendamentos (empresa_id, id)
);
create index if not exists doca_eventos_agendamento_idx on public.doca_eventos (empresa_id, agendamento_id, criado_em);

create or replace function grupo_bv.empresa_controle_recebimentos() returns uuid
language sql stable security definer set search_path = ''
as $acesso$
  select ativa.id from (select grupo_bv.empresa_ativa() as id) ativa
  where ativa.id is not null and auth.uid() is not null and (
    public.bv_admin_autorizado() or exists (
      select 1 from public.usuario_permissoes p
      where p.empresa_id = ativa.id and p.usuario_id = auth.uid()
        and p.modulo_nome = 'ControleRecebimentos' and p.permitido
    )
  )
$acesso$;
revoke all on function grupo_bv.empresa_controle_recebimentos() from public, anon;
grant execute on function grupo_bv.empresa_controle_recebimentos() to authenticated;

alter table public.doca_agendamentos enable row level security;
alter table public.doca_eventos enable row level security;
revoke all on public.doca_agendamentos, public.doca_eventos from public, anon, authenticated;
grant select on public.doca_agendamentos, public.doca_eventos to authenticated;
drop policy if exists doca_agendamentos_leitura on public.doca_agendamentos;
create policy doca_agendamentos_leitura on public.doca_agendamentos for select to authenticated
  using (empresa_id = (select grupo_bv.empresa_controle_recebimentos()));
drop policy if exists doca_eventos_leitura on public.doca_eventos;
create policy doca_eventos_leitura on public.doca_eventos for select to authenticated
  using (empresa_id = (select grupo_bv.empresa_controle_recebimentos()));

commit;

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

create or replace function public.doca_agendar(
  p_cnpj text, p_razao text, p_nota text, p_emissao date, p_placa text, p_motorista text, p_chegada timestamp
) returns uuid
language plpgsql security definer set search_path = ''
as $agendar$
declare
  empresa uuid := grupo_bv.empresa_controle_recebimentos();
  autor text;
  agendamento uuid;
begin
  if empresa is null then raise exception 'Acesso ao Controle de Recebimentos não autorizado.' using errcode = '42501'; end if;
  if p_chegada is null or not isfinite(p_chegada) or p_emissao is null or not isfinite(p_emissao) then
    raise exception 'Informe a data de emissão e a chegada prevista.' using errcode = '22023';
  end if;
  select nome into autor from public.usuarios where id = auth.uid();
  perform pg_advisory_xact_lock(hashtextextended('hazon:doca:' || empresa::text, 0));

  insert into public.doca_agendamentos (
    empresa_id, criado_por, responsavel, cnpj, razao_social, numero_nota, emissao_nota, placa, motorista,
    chegada_prevista, ordem_fila
  ) values (
    empresa, auth.uid(), coalesce(autor, 'Usuário'), regexp_replace(upper(p_cnpj), '[./ -]', '', 'g'), btrim(p_razao),
    btrim(p_nota), p_emissao, nullif(regexp_replace(upper(p_placa), '[- ]', '', 'g'), ''),
    nullif(btrim(p_motorista), ''), p_chegada, extract(epoch from p_chegada)
  ) returning id into agendamento;

  insert into public.doca_eventos (empresa_id, agendamento_id, usuario_id, responsavel, acao)
  values (empresa, agendamento, auth.uid(), coalesce(autor, 'Usuário'), 'agendar');
  return agendamento;
end;
$agendar$;

-- A função de operação mantém o bloqueio da fila durante a alteração das posições.
create or replace function grupo_bv.reordenar_fila_doca(
  p_empresa uuid, p_ids uuid[], p_pesos numeric[], p_id uuid, p_origem integer, p_destino integer
) returns void
language sql set search_path = ''
as $reordenar$
  -- Rotaciona as posições entre origem e destino. Mantém os pesos ligados à faixa de horários.
  with nova_ordem as (
    select id, pos, case
      when id = p_id then p_destino
      when p_origem < p_destino and pos > p_origem and pos <= p_destino then pos - 1
      when p_origem > p_destino and pos >= p_destino and pos < p_origem then pos + 1
      else pos end as nova_posicao
    from unnest(p_ids) with ordinality u(id, pos)
  )
  update public.doca_agendamentos a set
    ordem_fila = p_pesos[n.nova_posicao::integer] + n.nova_posicao * 0.000001,
    revisao = a.revisao + case when n.pos <> n.nova_posicao then 1 else 0 end
  from nova_ordem n where a.empresa_id = p_empresa and a.id = n.id;
$reordenar$;
revoke all on function grupo_bv.reordenar_fila_doca(uuid,uuid[],numeric[],uuid,integer,integer)
  from public, anon, authenticated;

create or replace function grupo_bv.situacao_doca(p_acao text, p_status text, p_posicao integer)
returns text
language sql immutable set search_path = ''
as $situacao$
  select case
      when p_acao = 'iniciar' and p_status = 'fila' and p_posicao = 1 then 'andamento'
      when p_acao = 'pausar' and p_status = 'andamento' then 'pausado'
      when p_acao = 'retomar' and p_status = 'pausado' then 'andamento'
      when p_acao = 'finalizar' and p_status in ('andamento','pausado') then 'finalizado'
      when p_acao = 'cancelar' and p_status in ('fila','andamento','pausado') then 'cancelado'
      else null end
$situacao$;
revoke all on function grupo_bv.situacao_doca(text,text,integer) from public, anon, authenticated;

create or replace function grupo_bv.fila_doca_no_dia(p_empresa uuid, p_dia date)
returns table(ids uuid[], pesos numeric[])
language sql stable set search_path = ''
as $fila_dia$
    select array_agg(q.id order by q.ordem_fila, q.criado_em, q.id),
      array_agg(q.ordem_fila order by q.ordem_fila, q.criado_em, q.id)
    from public.doca_agendamentos q
    where q.empresa_id = p_empresa and q.status = 'fila' and q.chegada_prevista::date = p_dia
$fila_dia$;
revoke all on function grupo_bv.fila_doca_no_dia(uuid,date) from public, anon, authenticated;

create or replace function public.doca_operar(
  p_id uuid, p_revisao integer, p_acao text, p_motivo text default null,
  p_destino uuid default null, p_posicao integer default null, p_posicao_destino integer default null,
  p_detalhe text default null
) returns void
language plpgsql security definer set search_path = ''
as $operar$
declare
  empresa uuid := grupo_bv.empresa_controle_recebimentos();
  item public.doca_agendamentos%rowtype;
  ids uuid[];
  pesos numeric[];
  origem integer;
  destino integer;
  justificativa text := nullif(btrim(p_motivo), '');
  detalhe text := nullif(btrim(p_detalhe), '');
  autor text;
  novo_status text;
begin
  if empresa is null then raise exception 'Acesso ao Controle de Recebimentos não autorizado.' using errcode = '42501'; end if;
  if char_length(justificativa) > 500 or char_length(detalhe) > 400 then
    raise exception 'A justificativa excede o tamanho permitido.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hazon:doca:' || empresa::text, 0));

  select * into item from public.doca_agendamentos where empresa_id = empresa and id = p_id for update;
  if not found then raise exception 'Agendamento não encontrado nesta empresa.' using errcode = 'P0002'; end if;
  if item.revisao is distinct from p_revisao then
    raise exception 'O agendamento mudou. Confira a lista atualizada e tente novamente.' using errcode = '40001';
  end if;

  if p_acao in ('mover','iniciar') and item.status = 'fila' then
    select fila.ids, fila.pesos into ids, pesos
    from grupo_bv.fila_doca_no_dia(empresa, item.chegada_prevista::date) fila;
    origem := array_position(ids, item.id);
    if origem is distinct from p_posicao then
      raise exception 'A ordem da fila mudou. Confira a lista atualizada.' using errcode = '40001';
    end if;
  end if;

  if p_acao = 'mover' and item.status = 'fila' then
    if justificativa is null or justificativa not in ('Mercadoria de Urgência','Ordem de Superior','Comum Acordo Demais Motoristas','Outros')
      or (justificativa = 'Outros' and detalhe is null) then
      raise exception 'Informe a justificativa para mudar a ordem.' using errcode = '22023';
    end if;
    destino := array_position(ids, p_destino);
    if destino is null or destino is distinct from p_posicao_destino or destino = origem then
      raise exception 'A ordem da fila mudou. Confira a lista atualizada.' using errcode = '40001';
    end if;

    if justificativa = 'Outros' then justificativa := justificativa || ': ' || detalhe; end if;
    perform grupo_bv.reordenar_fila_doca(empresa, ids, pesos, p_id, origem, destino);
  else
    novo_status := grupo_bv.situacao_doca(p_acao, item.status, origem);
    if novo_status is null then
      if p_acao = 'iniciar' and item.status = 'fila' then
        raise exception 'Inicie o primeiro caminhão da fila do dia ou altere a ordem com justificativa.';
      end if;
      raise exception 'A ação não é válida para a situação atual do recebimento.' using errcode = '22023';
    end if;
    if p_acao in ('pausar','cancelar') and justificativa is null then
      raise exception 'Informe a justificativa.' using errcode = '22023';
    end if;

    update public.doca_agendamentos set status = novo_status, revisao = revisao + 1,
      iniciado_em = case when p_acao = 'iniciar' then now() else iniciado_em end,
      encerrado_em = case when novo_status in ('finalizado','cancelado') then now() else null end,
      motivo_status = case when p_acao in ('pausar','cancelar') then justificativa end
    where empresa_id = empresa and id = p_id;
  end if;

  select nome into autor from public.usuarios where id = auth.uid();
  insert into public.doca_eventos (
    empresa_id, agendamento_id, usuario_id, responsavel, acao, motivo, posicao_anterior, posicao_nova
  ) values (empresa, p_id, auth.uid(), coalesce(autor, 'Usuário'), p_acao, justificativa, origem, destino);
end;
$operar$;

revoke all on function public.doca_agendar(text,text,text,date,text,text,timestamp) from public, anon;
revoke all on function public.doca_operar(uuid,integer,text,text,uuid,integer,integer,text) from public, anon;
grant execute on function public.doca_agendar(text,text,text,date,text,text,timestamp) to authenticated;
grant execute on function public.doca_operar(uuid,integer,text,text,uuid,integer,integer,text) to authenticated;
notify pgrst, 'reload schema';

commit;

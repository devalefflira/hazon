begin;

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

commit;

begin;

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
revoke all on function public.doca_operar(uuid,integer,text,text,uuid,integer,integer,text) from public, anon;
grant execute on function public.doca_operar(uuid,integer,text,text,uuid,integer,integer,text) to authenticated;
notify pgrst, 'reload schema';

commit;

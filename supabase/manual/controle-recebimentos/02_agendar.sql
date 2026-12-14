begin;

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

revoke all on function public.doca_agendar(text,text,text,date,text,text,timestamp) from public, anon;
grant execute on function public.doca_agendar(text,text,text,date,text,text,timestamp) to authenticated;

commit;

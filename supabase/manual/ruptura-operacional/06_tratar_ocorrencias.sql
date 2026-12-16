begin;

create or replace function public.osa_tratar(
  p_id uuid, p_revisao integer, p_acao text, p_detalhe text default null,
  p_local text default null, p_quantidade numeric default null, p_responsavel text default null,
  p_prazo timestamptz default null, p_prioridade text default null
) returns void
language plpgsql security definer set search_path = ''
as $tratar$
declare
  empresa uuid := grupo_bv.osa_empresa();
  item public.osa_ocorrencias%rowtype;
  destino text;
  detalhe text := nullif(btrim(p_detalhe),'');
  localizado text := nullif(btrim(p_local),'');
begin
  select * into item from public.osa_ocorrencias where empresa_id=empresa and id=p_id and encerrado_em is null for update;
  if not found then raise exception 'Ocorrência aberta não encontrada.'; end if;
  if item.revisao is distinct from p_revisao then raise exception 'A ocorrência mudou. Atualize a lista.' using errcode='40001'; end if;
  if p_quantidade is not null and (p_quantidade < 0 or p_quantidade >= 1e12) then raise exception 'Quantidade inválida.'; end if;
  destino := case
    when p_acao='atribuir' then case when item.estado='aberta' then 'tratamento' else item.estado end
    when p_acao='localizar' and localizado is not null then 'reposicao'
    when p_acao='outro_ponto' and localizado is not null then 'reposicao'
    when p_acao='divergencia' and localizado is not null and detalhe is not null then 'divergencia'
    when p_acao='abastecer' and detalhe is not null then 'abastecimento'
    when p_acao='repor' and p_quantidade > 0 then 'verificacao'
    when p_acao='verificar' and item.estado='verificacao' then 'resolvida'
    when p_acao='conferir_disponivel' and detalhe is not null then 'resolvida'
    when p_acao='retirar_mix' and detalhe is not null then 'retirada'
  end;
  if destino is null then raise exception 'Preencha os dados exigidos para esta ação.'; end if;
  if p_acao='atribuir' and nullif(btrim(p_responsavel),'') is null then raise exception 'Indique o responsável.'; end if;
  if p_acao='retirar_mix' then
    update public.osa_mix set ativo=false where empresa_id=empresa and endereco_id=item.endereco_id and produto_id=item.produto_id;
  end if;
  update public.osa_ocorrencias set estado=destino,revisao=revisao+1,
    encerrado_em=case when destino in ('resolvida','retirada') then now() end,
    responsavel=case when p_acao='atribuir' then btrim(p_responsavel) else responsavel end,
    prazo=case when p_acao='atribuir' then p_prazo else prazo end,
    prioridade=coalesce(p_prioridade,prioridade)
    where empresa_id=empresa and id=p_id;
  insert into public.osa_eventos (empresa_id,ocorrencia_id,autor,acao,detalhe,local_verificado,quantidade)
    values (empresa,p_id,auth.uid(),p_acao,detalhe,localizado,p_quantidade);
end;
$tratar$;
revoke all on function public.osa_tratar(uuid,integer,text,text,text,numeric,text,timestamptz,text) from public, anon;
grant execute on function public.osa_tratar(uuid,integer,text,text,text,numeric,text,timestamptz,text) to authenticated;

commit;

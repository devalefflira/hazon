begin;

create or replace function grupo_bv.osa_observar(p_ronda public.osa_rondas, p_produto uuid, p_resultado text) returns void
language plpgsql set search_path = ''
as $observar$
declare
  ocorrencia uuid;
  posicao uuid;
  referencia timestamptz;
  saldo numeric;
begin
  if p_resultado in ('baixo','vazio','fora_local','fora_mix') then
    select p.id, p.referencia into posicao, referencia from public.osa_posicoes p
      where p.empresa_id=p_ronda.empresa_id and p.loja=p_ronda.loja and p.publicado_em is not null
      order by p.referencia desc limit 1;
    select sum(s.saldo) into saldo from public.osa_saldos s
      where s.empresa_id=p_ronda.empresa_id and s.posicao_id=posicao and s.produto_id=p_produto;
    insert into public.osa_ocorrencias (
      empresa_id,endereco_id,produto_id,loja,tipo,saldo_erp,referencia_erp
    ) values (
      p_ronda.empresa_id,p_ronda.endereco_id,p_produto,p_ronda.loja,p_resultado,saldo,referencia
    )
    on conflict (empresa_id,endereco_id,produto_id) where encerrado_em is null
      do update set ultima_observacao_em=now(), tipo=excluded.tipo
    returning id into ocorrencia;
  else
    select id into ocorrencia from public.osa_ocorrencias where empresa_id=p_ronda.empresa_id
      and endereco_id=p_ronda.endereco_id and produto_id=p_produto and encerrado_em is null;
  end if;
  if ocorrencia is not null then
    insert into public.osa_eventos (empresa_id,ocorrencia_id,autor,acao,detalhe)
      values (p_ronda.empresa_id,ocorrencia,auth.uid(),'observacao',p_resultado);
  end if;
end;
$observar$;
revoke all on function grupo_bv.osa_observar(public.osa_rondas,uuid,text) from public, anon, authenticated;

create or replace function public.osa_checar(p_ronda uuid, p_produto uuid, p_resultado text, p_quantidade numeric default null) returns void
language plpgsql security definer set search_path = ''
as $checar$
declare
  empresa uuid := grupo_bv.osa_empresa();
  ronda public.osa_rondas%rowtype;
begin
  select * into ronda from public.osa_rondas where empresa_id=empresa and id=p_ronda and concluido_em is null for update;
  if not found then raise exception 'Ronda aberta não encontrada.'; end if;
  if p_resultado is null or p_resultado not in ('disponivel','baixo','vazio','fora_local','fora_mix')
    or (p_resultado='vazio' and coalesce(p_quantidade,0) <> 0) then
    raise exception 'Resultado da conferência inválido.';
  end if;

  if p_resultado='fora_mix' then
    insert into public.osa_checagens (
      empresa_id,ronda_id,produto_id,codigo,descricao,unidade,esperado,ordem,resultado,quantidade,verificado_em,verificado_por
    ) select empresa,p_ronda,p.id,p.codprod,p.descricao,p.unidade,false,2147483647,p_resultado,p_quantidade,now(),auth.uid()
      from public.produtos p where p.id=p_produto
    on conflict (empresa_id,ronda_id,produto_id) do update
      set quantidade=excluded.quantidade, verificado_em=now(), verificado_por=auth.uid()
      where not osa_checagens.esperado;
  else
    update public.osa_checagens set resultado=p_resultado,
      quantidade=case when p_resultado='vazio' then 0 else p_quantidade end,
      verificado_em=now(), verificado_por=auth.uid()
    where empresa_id=empresa and ronda_id=p_ronda and produto_id=p_produto and esperado;
  end if;
  if not found then raise exception 'Produto não corresponde ao mix desta ronda.'; end if;
  perform grupo_bv.osa_observar(ronda,p_produto,p_resultado);
end;
$checar$;
revoke all on function public.osa_checar(uuid,uuid,text,numeric) from public, anon;
grant execute on function public.osa_checar(uuid,uuid,text,numeric) to authenticated;

commit;

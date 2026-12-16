begin;

create or replace function public.osa_iniciar_posicao(p_loja text, p_referencia timestamptz, p_arquivo text, p_total integer) returns uuid
language plpgsql security definer set search_path = ''
as $iniciar$
declare empresa uuid := grupo_bv.osa_empresa(); posicao uuid;
begin
  if p_referencia is null or not isfinite(p_referencia) or p_referencia > now() then
    raise exception 'Informe a data e hora da posição já emitida.';
  end if;
  if not exists (select 1 from public.osa_enderecos where empresa_id=empresa and loja=p_loja) then
    raise exception 'Loja não encontrada na empresa ativa.';
  end if;
  insert into public.osa_posicoes (empresa_id,loja,referencia,arquivo,total_esperado,autor)
    values (empresa,p_loja,p_referencia,left(p_arquivo,255),p_total,auth.uid()) returning id into posicao;
  return posicao;
end;
$iniciar$;

create or replace function public.osa_gravar_saldos(p_posicao uuid, p_linhas jsonb) returns void
language plpgsql security definer set search_path = ''
as $saldos$
declare empresa uuid := grupo_bv.osa_empresa(); gravadas integer;
begin
  perform 1 from public.osa_posicoes where empresa_id=empresa and id=p_posicao and autor=auth.uid() and publicado_em is null for update;
  if not found then raise exception 'Importação aberta não encontrada.'; end if;
  if jsonb_typeof(p_linhas) is distinct from 'array' or jsonb_array_length(p_linhas) not between 1 and 1000 then
    raise exception 'Envie entre 1 e 1000 linhas por lote.';
  end if;
  insert into public.osa_saldos (empresa_id,posicao_id,produto_id,local,saldo)
    select empresa,p_posicao,p.id,coalesce(l.local,''),l.saldo
    from jsonb_to_recordset(p_linhas) as l(codigo text,local text,saldo numeric)
    join public.produtos p on p.codprod=l.codigo
  on conflict (empresa_id,posicao_id,produto_id,local) do update set saldo=excluded.saldo;
  get diagnostics gravadas = row_count;
  if gravadas <> jsonb_array_length(p_linhas) then raise exception 'O lote contém códigos ausentes no catálogo.'; end if;
end;
$saldos$;
revoke all on function public.osa_iniciar_posicao(text,timestamptz,text,integer) from public, anon;
grant execute on function public.osa_iniciar_posicao(text,timestamptz,text,integer) to authenticated;
revoke all on function public.osa_gravar_saldos(uuid,jsonb) from public, anon;
grant execute on function public.osa_gravar_saldos(uuid,jsonb) to authenticated;

commit;

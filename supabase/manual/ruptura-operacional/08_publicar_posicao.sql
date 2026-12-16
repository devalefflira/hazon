begin;

create or replace function public.osa_finalizar_posicao(p_posicao uuid, p_cancelar boolean default false) returns void
language plpgsql security definer set search_path = ''
as $publicar$
declare empresa uuid := grupo_bv.osa_empresa(); posicao public.osa_posicoes%rowtype;
begin
  select * into posicao from public.osa_posicoes where empresa_id=empresa and id=p_posicao
    and autor=auth.uid() and publicado_em is null for update;
  if not found then raise exception 'Importação aberta não encontrada.'; end if;
  if p_cancelar then
    delete from public.osa_posicoes where empresa_id=empresa and id=p_posicao;
    return;
  end if;
  if posicao.total_esperado <> (select count(*) from public.osa_saldos where empresa_id=empresa and posicao_id=p_posicao) then
    raise exception 'A posição está incompleta. Confira a importação.';
  end if;
  if exists (
    select 1 from public.osa_saldos s where s.empresa_id=empresa and s.posicao_id=p_posicao
    group by s.produto_id having bool_or(s.local='') and bool_or(s.local<>'')
  ) then raise exception 'O mesmo produto tem saldo total e saldo por local na planilha.'; end if;
  update public.osa_posicoes set publicado_em=now() where empresa_id=empresa and id=p_posicao;
end;
$publicar$;
revoke all on function public.osa_finalizar_posicao(uuid,boolean) from public, anon;
grant execute on function public.osa_finalizar_posicao(uuid,boolean) to authenticated;
notify pgrst, 'reload schema';

commit;

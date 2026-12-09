begin;

create or replace function public.inventario_excluir_coleta(p_inventario uuid, p_versao integer)
returns void
language plpgsql security invoker set search_path = ''
as $excluir_coleta$
declare
  empresa uuid := grupo_bv.empresa_ativa();
  versao_atual integer;
begin
  if empresa is null or auth.uid() is null then
    raise exception 'Selecione uma empresa para excluir a coleta.' using errcode = '42501';
  end if;

  if not public.bv_admin_autorizado() and not exists (
    select 1 from public.usuario_permissoes p
    where p.usuario_id = auth.uid() and p.empresa_id = empresa
      and p.modulo_nome = 'Inventario' and p.permitido
  ) then
    raise exception 'Seu usuário não tem acesso ao Inventário nesta empresa.' using errcode = '42501';
  end if;

  select i.versao_contagem into versao_atual
  from public.inventarios i
  where i.empresa_id = empresa and i.id = p_inventario
  for update;

  if not found then
    raise exception 'Coleta não encontrada nesta empresa.' using errcode = 'P0002';
  end if;

  if p_versao is distinct from versao_atual then
    raise exception 'A coleta foi alterada em outra sessão. Revise a coleta atualizada antes de excluir.' using errcode = '40001';
  end if;

  -- O gatilho de Vencimentos usa FOR KEY SHARE no item ao criar o vínculo.
  perform 1 from public.inventario_itens i
  where i.empresa_id = empresa and i.inventario_id = p_inventario
  for update;

  if exists (
    select 1
    from public.inventario_itens i
    join public.vencimentos_ciclos c
      on c.empresa_id = i.empresa_id and c.origem = 'Inventário' and c.item_origem_id = i.id
    where i.empresa_id = empresa and i.inventario_id = p_inventario
  ) then
    raise exception 'A coleta tem itens vinculados a ciclos de Vencimentos e não pode ser excluída.';
  end if;

  delete from public.inventario_itens
  where empresa_id = empresa and inventario_id = p_inventario;

  delete from public.inventarios
  where empresa_id = empresa and id = p_inventario;
end;
$excluir_coleta$;

revoke all on function public.inventario_excluir_coleta(uuid, integer) from public, anon;
grant execute on function public.inventario_excluir_coleta(uuid, integer) to authenticated;

notify pgrst, 'reload schema';
commit;

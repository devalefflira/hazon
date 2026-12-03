begin;

select grupo_bv.preparar_migracao_catalogo();
drop function grupo_bv.preparar_migracao_catalogo();

alter table public.produtos enable row level security;
revoke all on public.produtos from public, anon, authenticated;
grant select, insert, update on public.produtos to authenticated;
drop policy if exists bv_catalogo_leitura on public.produtos;
drop policy if exists bv_catalogo_insercao on public.produtos;
drop policy if exists bv_catalogo_edicao on public.produtos;
create policy bv_catalogo_leitura on public.produtos for select to authenticated
  using ((select grupo_bv.empresa_ativa()) is not null);
create policy bv_catalogo_insercao on public.produtos for insert to authenticated
  with check ((select grupo_bv.pode_manter_catalogo('Produtos')));
create policy bv_catalogo_edicao on public.produtos for update to authenticated
  using ((select grupo_bv.pode_manter_catalogo('Produtos')))
  with check ((select grupo_bv.pode_manter_catalogo('Produtos')));

grant execute on function public.importar_catalogo_produtos(jsonb) to authenticated;
grant execute on function public.atualizar_preco_catalogo(uuid,numeric) to authenticated;

notify pgrst, 'reload schema';

commit;

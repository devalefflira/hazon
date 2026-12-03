begin;

create or replace function grupo_bv.pode_manter_catalogo(p_modulo text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from (select grupo_bv.empresa_ativa() as id) ativa
    where ativa.id is not null and (
      public.bv_admin_autorizado() or exists (
        select 1 from public.usuario_permissoes p
        where p.usuario_id = auth.uid() and p.empresa_id = ativa.id
          and p.modulo_nome = p_modulo and p.permitido
      )
    )
  )
$$;
revoke all on function grupo_bv.pode_manter_catalogo(text) from public, anon;
grant execute on function grupo_bv.pode_manter_catalogo(text) to authenticated;

create or replace function public.atualizar_preco_catalogo(p_produto uuid, p_valor numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not grupo_bv.pode_manter_catalogo('AssistentePrecificacao') then
    raise exception 'Sem acesso para ajustar preços na empresa ativa.' using errcode = '42501';
  end if;
  if p_valor is null or p_valor < 0 or p_valor in ('NaN'::numeric, 'Infinity'::numeric) then
    raise exception 'Preço de venda inválido.';
  end if;

  update public.produtos set pvenda = p_valor, updated_at = now() where id = p_produto;
  if not found then raise exception 'Produto não encontrado no catálogo.'; end if;
end;
$$;
revoke all on function public.atualizar_preco_catalogo(uuid,numeric) from public, anon;
revoke execute on function public.atualizar_preco_catalogo(uuid,numeric) from authenticated;

commit;

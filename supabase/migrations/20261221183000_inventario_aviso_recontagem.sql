begin;

alter table public.inventario_itens add column if not exists contado_por uuid;

create or replace function grupo_bv.inventario_registrar_autoria()
returns trigger language plpgsql set search_path = ''
as $autor$
begin
  if tg_op = 'INSERT' then
    new.contado_por := auth.uid();
    new.contado_em := statement_timestamp();
  elsif row(new.produto_id, new.local_captura_id, new.quantidade_contabilizada)
      is distinct from row(old.produto_id, old.local_captura_id, old.quantidade_contabilizada) then
    new.contado_por := auth.uid();
    new.contado_em := statement_timestamp();
  else
    new.contado_por := old.contado_por;
    new.contado_em := old.contado_em;
  end if;
  return new;
end;
$autor$;

revoke all on function grupo_bv.inventario_registrar_autoria() from public, anon, authenticated;
drop trigger if exists inventario_registrar_autoria on public.inventario_itens;
create trigger inventario_registrar_autoria before insert or update on public.inventario_itens
  for each row execute function grupo_bv.inventario_registrar_autoria();

create index if not exists inventario_itens_empresa_produto_local_idx
  on public.inventario_itens (empresa_id, produto_id, local_captura_id);

create or replace function public.inventario_ultima_contagem(p_produto uuid, p_local uuid)
returns table (codigo_coleta text, contado_em timestamptz, dia_coleta date, operador text, responsavel text)
language plpgsql stable security definer set search_path = ''
as $historico$
declare
  empresa uuid := grupo_bv.empresa_ativa();
  usuario uuid := auth.uid();
begin
  if empresa is null or usuario is null or (
    not public.bv_admin_autorizado() and not exists (
      select 1 from public.usuario_permissoes u
      where u.usuario_id = usuario and u.empresa_id = empresa
        and u.modulo_nome = 'Inventario' and u.permitido
    )
  ) then
    raise exception 'Sem acesso ao Inventário nesta empresa.' using errcode = '42501';
  end if;

  return query
    select i.codigo_customizado::text, t.contado_em, i.data_registro::date,
      autor.nome::text, responsavel.nome::text
    from public.inventario_itens t
    join public.inventarios i on i.id = t.inventario_id and i.empresa_id = empresa
    left join public.usuarios autor on autor.id = t.contado_por
    left join public.usuarios responsavel on responsavel.id = i.usuario_id
    where t.empresa_id = empresa and t.produto_id = p_produto and t.local_captura_id = p_local
    order by coalesce(t.contado_em, (i.data_registro::date + i.hora_registro::time) at time zone 'UTC',
      i.data_registro::date::timestamp at time zone 'America/Sao_Paulo') desc nulls last,
      t.ordem_captura desc nulls last, t.id desc
    limit 1;
end;
$historico$;

revoke all on function public.inventario_ultima_contagem(uuid, uuid) from public, anon, authenticated;
grant execute on function public.inventario_ultima_contagem(uuid, uuid) to authenticated;
notify pgrst, 'reload schema';
commit;

begin;

alter table public.inventario_itens add column if not exists contado_em timestamptz;
alter table public.inventario_itens alter column contado_em set default now();

create index if not exists inventario_itens_empresa_produto_idx
  on public.inventario_itens (empresa_id, produto_id);

create or replace function public.inventario_listar_produtos(
  p_inicio date, p_fim date, p_busca text, p_codigo_exato boolean, p_offset integer
)
returns table (produto_id uuid, descricao text, codprod text, codbarra text, locais jsonb)
language plpgsql stable security invoker set search_path = ''
as $itens$
declare
  empresa uuid := grupo_bv.empresa_ativa();
  termo text := btrim(coalesce(p_busca, ''));
begin
  if empresa is null or auth.uid() is null or (
    not public.bv_admin_autorizado() and not exists (
      select 1 from public.usuario_permissoes u
      where u.usuario_id = auth.uid() and u.empresa_id = empresa
        and u.modulo_nome = 'Inventario' and u.permitido
    )
  ) then
    raise exception 'Sem acesso ao Inventário nesta empresa.' using errcode = '42501';
  end if;

  return query
    with contados as not materialized (
      select t.produto_id, t.local_captura_id, t.id,
        coalesce((t.contado_em at time zone 'America/Sao_Paulo')::date, i.data_registro::date) as dia,
        t.contado_em, i.codigo_customizado::text as codigo
      from public.inventario_itens t
      join public.inventarios i on i.id = t.inventario_id and i.empresa_id = empresa
      where t.empresa_id = empresa
    ), periodo as not materialized (
      select c.* from contados c
      where (p_inicio is null or c.dia >= p_inicio) and (p_fim is null or c.dia <= p_fim)
    ), pagina as materialized (
      select p.id, p.descricao::text as nome, p.codprod::text as sistema, p.codbarra::text as barras,
        translate(lower(p.descricao::text), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc') collate "C" as ordem
      from public.produtos p
      where (termo = '' or p.codbarra::text = termo
        or (not p_codigo_exato and (p.codprod::text = termo or strpos(
          translate(lower(p.descricao::text), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'),
          translate(lower(termo), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
        ) > 0)))
        and exists (select 1 from periodo c where c.produto_id = p.id)
      order by ordem, p.id
      limit 26 offset greatest(p_offset, 0)
    )
    select p.id, p.nome, p.sistema, p.barras, d.locais
    from pagina p
    cross join lateral (
      select jsonb_agg(jsonb_build_object(
        'id', a.local_captura_id, 'nome', coalesce(l.nome, 'Local não informado'),
        'dia', a.dia, 'codigo_coleta', a.codigo, 'data_da_coleta', a.contado_em is null
      ) order by l.nome, a.local_captura_id) as locais
      from (
        select distinct on (c.local_captura_id) c.*
        from periodo c where c.produto_id = p.id
        order by c.local_captura_id, c.dia desc nulls last, c.contado_em desc nulls last, c.id desc
      ) a
      left join public.locais_captura l on l.id = a.local_captura_id and l.empresa_id = empresa
    ) d
    order by p.ordem, p.id;
end;
$itens$;

revoke all on function public.inventario_listar_produtos(date,date,text,boolean,integer) from public, anon;
grant execute on function public.inventario_listar_produtos(date,date,text,boolean,integer) to authenticated;
notify pgrst, 'reload schema';
commit;

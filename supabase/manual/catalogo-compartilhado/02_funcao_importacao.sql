begin;

create or replace function public.importar_catalogo_produtos(p_produtos jsonb) returns integer
language plpgsql set search_path = '' as $$
declare
  total integer;
begin
  if not grupo_bv.pode_manter_catalogo('Produtos') then
    raise exception 'Sem acesso para importar o catálogo na empresa ativa.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_produtos) is distinct from 'array' then
    raise exception 'Envie uma lista de produtos.';
  end if;
  if jsonb_array_length(p_produtos) not between 1 and 500 then
    raise exception 'Importe de 1 a 500 produtos por lote.';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_produtos) as x(codprod text, descricao text)
    where nullif(btrim(x.codprod), '') is null or nullif(btrim(x.descricao), '') is null
  ) then raise exception 'Código e descrição são obrigatórios.'; end if;

  with entrada as materialized (
    select btrim(x.codprod) as codprod, upper(btrim(x.descricao)) as descricao,
           nullif(btrim(x.codbarra), '') as codbarra, nullif(upper(btrim(x.unidade)), '') as unidade,
           x.custoreal, x.pvenda, nullif(upper(btrim(x.departamento)), '') as departamento,
           nullif(upper(btrim(x.secao)), '') as secao, nullif(upper(btrim(x.categoria)), '') as categoria
    from jsonb_to_recordset(p_produtos) as x(
      codprod text, descricao text, codbarra text, unidade text, custoreal numeric, pvenda numeric,
      departamento text, secao text, categoria text
    )
  )
  insert into public.produtos (
    codprod, descricao, codbarra, unidade, custoreal, pvenda, departamento, secao, categoria
  )
  select codprod, descricao, codbarra, coalesce(unidade, 'UN'), custoreal, pvenda, departamento, secao, categoria
  from entrada order by codprod
  on conflict (codprod) do update
  set descricao = excluded.descricao,
      codbarra = coalesce(excluded.codbarra, produtos.codbarra),
      unidade = coalesce((select e.unidade from entrada e where e.codprod = excluded.codprod), produtos.unidade),
      custoreal = coalesce(excluded.custoreal, produtos.custoreal),
      pvenda = coalesce(excluded.pvenda, produtos.pvenda),
      departamento = coalesce(excluded.departamento, produtos.departamento),
      secao = coalesce(excluded.secao, produtos.secao),
      categoria = coalesce(excluded.categoria, produtos.categoria),
      updated_at = now();

  get diagnostics total = row_count;
  return total;
end;
$$;
revoke all on function public.importar_catalogo_produtos(jsonb) from public, anon;
revoke execute on function public.importar_catalogo_produtos(jsonb) from authenticated;

commit;

begin;

create or replace function public.inventario_cadastrar_produto(
  p_inventario uuid, p_codbarra text, p_descricao text, p_pvenda numeric, p_margem numeric
) returns jsonb
language plpgsql security definer set search_path = ''
as $cadastro_rapido$
declare
  empresa uuid := grupo_bv.empresa_ativa();
  coleta public.inventarios%rowtype;
  produto public.produtos%rowtype;
  codigo text := btrim(p_codbarra);
  descricao text := upper(btrim(p_descricao));
  correspondencias integer;
begin
  if empresa is null or auth.uid() is null or not grupo_bv.pode_manter_catalogo('Inventario') then
    raise exception 'Seu usuário não tem acesso ao Inventário nesta empresa.' using errcode = '42501';
  end if;

  select * into coleta from public.inventarios
  where id = p_inventario and empresa_id = empresa for key share;
  if not found then
    raise exception 'Coleta não encontrada nesta empresa.' using errcode = 'P0002';
  end if;

  if codigo is null or codigo = '' or codigo ~ '[[:space:][:cntrl:]]' or length(codigo) > 64 then
    raise exception 'Informe um código de barras válido.' using errcode = '22023';
  end if;
  if descricao is null or descricao = '' or length(descricao) > 200 then
    raise exception 'Informe uma descrição de até 200 caracteres.' using errcode = '22023';
  end if;
  if p_pvenda is null or p_pvenda <= 0 or p_pvenda >= 1e10
    or p_margem is null or p_margem > 100 or p_margem <= -1e10 then
    raise exception 'Informe um preço de venda positivo e uma margem de até 100%%.' using errcode = '22023';
  end if;

  -- Serializa a conferência de EAN com gravações do catálogo. O EAN pode se repetir nos cadastros legados.
  lock table public.produtos in share row exclusive mode;

  select count(*) into correspondencias from public.produtos p where p.codbarra = codigo;
  if correspondencias > 1 then
    raise exception 'Há mais de um produto com este código de barras. Selecione o produto na busca.';
  elsif correspondencias = 1 then
    select p.* into produto from public.produtos p where p.codbarra = codigo;
  else
    if exists (select 1 from public.produtos p where p.codprod = codigo) then
      raise exception 'Este código já é usado como código do sistema. Confira o produto na busca.';
    end if;

    insert into public.produtos (
      codprod, codbarra, descricao, unidade, pvenda, custoreal, departamento, secao, categoria
    ) values (
      codigo, codigo, descricao, 'UN', p_pvenda, round(p_pvenda * (1 - p_margem / 100), 2),
      coleta.departamento, coleta.secao, coleta.categoria
    ) returning * into produto;
  end if;

  return jsonb_build_object(
    'id', produto.id, 'codprod', produto.codprod, 'codbarra', produto.codbarra,
    'descricao', produto.descricao, 'unidade', produto.unidade,
    'custoreal', produto.custoreal, 'pvenda', produto.pvenda, 'departamento', produto.departamento,
    'secao', produto.secao, 'categoria', produto.categoria
  );
end;
$cadastro_rapido$;

revoke all on function public.inventario_cadastrar_produto(uuid, text, text, numeric, numeric) from public, anon;
grant execute on function public.inventario_cadastrar_produto(uuid, text, text, numeric, numeric) to authenticated;
notify pgrst, 'reload schema';

commit;

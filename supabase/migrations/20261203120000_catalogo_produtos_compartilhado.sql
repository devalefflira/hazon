begin;

lock table public.produtos in access exclusive mode;

-- Não escolher automaticamente qual custo/preço prevalece em códigos já duplicados.
do $$
declare
  duplicado text;
  fk record;
begin
  select codprod into duplicado from public.produtos group by codprod having count(*) > 1 limit 1;
  if found then
    raise exception 'Catálogo compartilhado cancelado: código % já está duplicado entre empresas. Nenhum produto foi alterado.', duplicado;
  end if;

  for fk in
    select c.oid, c.conrelid as tabela, c.conname as nome, c.conkey, c.confkey,
           fonte.attname as coluna, pg_get_constraintdef(c.oid) as ddl
    from pg_constraint c
    join pg_attribute alvo on alvo.attrelid = c.confrelid and alvo.attname = 'id' and alvo.attnum = any(c.confkey)
    join pg_attribute fonte on fonte.attrelid = c.conrelid
      and fonte.attnum = c.conkey[array_position(c.confkey, alvo.attnum)]
    where c.contype = 'f' and c.confrelid = 'public.produtos'::regclass and cardinality(c.confkey) > 1
  loop
    if fk.ddl not like 'FOREIGN KEY (empresa_id, %) REFERENCES produtos(empresa_id, id)%'
       and fk.ddl not like 'FOREIGN KEY (empresa_id, %) REFERENCES public.produtos(empresa_id, id)%' then
      raise exception 'Chave de produto não prevista: % (%).', fk.nome, fk.ddl;
    end if;

    execute format('alter table %s drop constraint %I', fk.tabela::regclass, fk.nome);
    if not exists (
      select 1 from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attname = fk.coluna and c.conkey = array[a.attnum]
      where c.contype = 'f' and c.conrelid = fk.tabela and c.confrelid = 'public.produtos'::regclass
        and cardinality(c.confkey) = 1
        and exists (select 1 from pg_attribute p where p.attrelid = c.confrelid and p.attname = 'id'
                    and c.confkey = array[p.attnum])
    ) then
      execute format('alter table %s add constraint %I %s', fk.tabela::regclass, fk.nome,
        replace(replace(fk.ddl, 'FOREIGN KEY (empresa_id, ', 'FOREIGN KEY ('), '(empresa_id, id)', '(id)'));
    end if;
  end loop;
end;
$$;

create unique index if not exists produtos_codprod_catalogo_uidx on public.produtos(codprod);

-- Atualiza apenas as funções que buscavam o produto pelo antigo vínculo de empresa.
do $$
declare
  assinatura text;
  objeto regprocedure;
  atual text;
  novo text;
begin
  foreach assinatura in array array[
    'public.cotacao_publica_obter(text)',
    'public.pedido_publico_obter(text)',
    'grupo_bv.salvar_itens_receita(uuid,uuid,jsonb,jsonb)',
    'public.salvar_receita(uuid,integer,text,text,numeric,text,numeric,text,jsonb)'
  ] loop
    objeto := to_regprocedure(assinatura);
    if objeto is null then continue; end if;
    atual := pg_get_functiondef(objeto);
    novo := replace(atual, 'where p.empresa_id=v.empresa_id and exists', 'where exists');
    novo := replace(novo, '(p.empresa_id,p.id)=(i.empresa_id,i.produto_id)', 'p.id=i.produto_id');
    novo := replace(novo, ' and p.empresa_id = empresa', '');
    if novo <> atual then execute novo; end if;
    if novo ~* '(from|join) public\.produtos p (where|on)[^\n]*p\.empresa_id' then
      raise exception 'A função % ainda consulta o antigo vínculo de produtos.', assinatura;
    end if;
  end loop;
end;
$$;

drop policy if exists bv_escopo on public.produtos;
alter table public.produtos drop column if exists empresa_id;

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
grant execute on function public.importar_catalogo_produtos(jsonb) to authenticated;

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
grant execute on function public.atualizar_preco_catalogo(uuid,numeric) to authenticated;

notify pgrst, 'reload schema';
commit;

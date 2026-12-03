begin;

create or replace function grupo_bv.preparar_migracao_catalogo() returns void
language plpgsql set search_path = public, pg_catalog as $catalogo$
declare
  duplicado text;
  fk record;
  assinatura text;
  objeto regprocedure;
  atual text;
  novo text;
begin
  lock table public.produtos in access exclusive mode;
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

create unique index if not exists produtos_codprod_catalogo_uidx on public.produtos(codprod);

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

drop policy if exists bv_escopo on public.produtos;
alter table public.produtos drop column if exists empresa_id;
end;
$catalogo$;
revoke all on function grupo_bv.preparar_migracao_catalogo() from public, anon, authenticated, service_role;

commit;

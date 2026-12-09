begin;

alter table public.inventarios
  add column tipo_coleta text,
  add column local_padrao_id uuid,
  add column versao_contagem integer not null default 0,
  add constraint inventarios_tipo_coleta_check check (
    tipo_coleta is null or (
      local_padrao_id is not null and (
        (tipo_coleta = 'Geral' and departamento is null and secao is null and categoria is null)
        or (tipo_coleta = 'Departamentalizada' and nullif(btrim(departamento), '') is not null
          and nullif(btrim(secao), '') is not null)
      )
    )
  ),
  add constraint inventarios_local_padrao_fkey foreign key (empresa_id, local_padrao_id)
    references public.locais_captura (empresa_id, id);

alter table public.inventario_itens
  add column forma_contagem text not null default 'Unidade',
  add column quantidade_informada numeric,
  add column fator_conversao numeric,
  add column custo_unitario_contagem numeric,
  add constraint inventario_itens_forma_check check (
    (forma_contagem = 'Unidade' and fator_conversao is null
      and (quantidade_informada is null or (quantidade_informada > 0
        and quantidade_contabilizada = quantidade_informada)))
    or (forma_contagem in ('Caixa', 'Fardo', 'Saco', 'Pacote')
      and quantidade_informada is not null and quantidade_informada > 0
      and fator_conversao is not null and fator_conversao > 0
      and quantidade_contabilizada = quantidade_informada * fator_conversao)
  );

create index if not exists inventario_itens_empresa_inventario_id_idx
  on public.inventario_itens (empresa_id, inventario_id, id);

create or replace function public.inventario_gravar_contagem(
  p_inventario uuid, p_versao integer, p_acao text, p_itens jsonb, p_removidos uuid[]
) returns void
language plpgsql security invoker set search_path = ''
as $inventario$
declare
  empresa uuid := grupo_bv.empresa_ativa();
  coleta public.inventarios%rowtype;
  anterior public.inventario_itens%rowtype;
  produto public.produtos%rowtype;
  item record;
  quantidade numeric;
  custo numeric;
  lote_contado text;
begin
  if empresa is null or auth.uid() is null then
    raise exception 'Selecione uma empresa para gravar a coleta.' using errcode = '42501';
  end if;

  if not public.bv_admin_autorizado() and not exists (
    select 1 from public.usuario_permissoes p
    where p.usuario_id = auth.uid() and p.empresa_id = empresa
      and p.modulo_nome = 'Inventario' and p.permitido
  ) then
    raise exception 'Seu usuário não tem acesso à contagem de inventário nesta empresa.' using errcode = '42501';
  end if;

  select * into coleta from public.inventarios
  where empresa_id = empresa and id = p_inventario for update;
  if not found then
    raise exception 'Coleta não encontrada nesta empresa.' using errcode = 'P0002';
  end if;
  if p_versao is distinct from coleta.versao_contagem then
    raise exception 'A coleta foi alterada em outra sessão. Reabra a coleta antes de editar.' using errcode = '40001';
  end if;
  if p_acao is null or p_acao not in ('pausar', 'salvar', 'cancelar') then
    raise exception 'Ação de coleta inválida.' using errcode = '22023';
  end if;
  if p_acao = 'cancelar' and coleta.status = 'Finalizado' then
    raise exception 'A coleta finalizada só pode ser editada.' using errcode = '22023';
  end if;

  -- Ações de vencimento existentes dependem da identidade do item original.
  if exists (
    select 1 from public.inventario_itens i
    join public.vencimentos_ciclos c on c.empresa_id = i.empresa_id
      and c.origem = 'Inventário' and c.item_origem_id = i.id
    where i.empresa_id = empresa and i.inventario_id = coleta.id
      and (p_acao = 'cancelar' or i.id = any(p_removidos))
  ) then
    raise exception 'Há itens selecionados para remoção com ciclo de vencimento vinculado.';
  end if;

  delete from public.inventario_itens
  where empresa_id = empresa and inventario_id = coleta.id
    and (p_acao = 'cancelar' or id = any(p_removidos));

  if p_acao = 'cancelar' then
    delete from public.inventarios where empresa_id = empresa and id = coleta.id;
    return;
  end if;

  for item in select * from jsonb_to_recordset(p_itens) as dados(
    id uuid, produto_id uuid, local_captura_id uuid, forma_contagem text,
    quantidade_informada numeric, fator_conversao numeric, lote text, data_validade date
  ) loop
    if item.id is null or item.quantidade_informada is null
      or item.quantidade_informada <= 0 or item.quantidade_informada >= 1e15
      or item.forma_contagem is null
      or item.forma_contagem not in ('Unidade', 'Caixa', 'Fardo', 'Saco', 'Pacote')
      or (item.forma_contagem = 'Unidade' and item.fator_conversao is not null)
      or (item.forma_contagem <> 'Unidade' and (item.fator_conversao is null
        or item.fator_conversao <= 0 or item.fator_conversao >= 1e15)) then
      raise exception 'Forma de contagem, quantidade ou fator inválido.';
    end if;

    select * into produto from public.produtos where id = item.produto_id;
    if not found then
      raise exception 'Produto não encontrado no catálogo.';
    end if;
    select * into anterior from public.inventario_itens
    where empresa_id = empresa and inventario_id = coleta.id and id = item.id for update;

    if (anterior.id is null or anterior.produto_id is distinct from produto.id)
      and coleta.departamento is not null and coleta.secao is not null and (
        upper(regexp_replace(btrim(coalesce(produto.departamento, '')), '[[:space:]]+', ' ', 'g'))
          <> upper(regexp_replace(btrim(coleta.departamento), '[[:space:]]+', ' ', 'g'))
        or upper(regexp_replace(btrim(coalesce(produto.secao, '')), '[[:space:]]+', ' ', 'g'))
          <> upper(regexp_replace(btrim(coleta.secao), '[[:space:]]+', ' ', 'g'))
        or (coleta.categoria is not null
          and upper(regexp_replace(btrim(coalesce(produto.categoria, '')), '[[:space:]]+', ' ', 'g'))
            <> upper(regexp_replace(btrim(coleta.categoria), '[[:space:]]+', ' ', 'g')))
      ) then
      raise exception 'O produto não pertence ao escopo da coleta.';
    end if;

    quantidade := item.quantidade_informada * coalesce(item.fator_conversao, 1);
    lote_contado := nullif(btrim(item.lote), '');
    custo := case when anterior.produto_id = produto.id then
      coalesce(anterior.custo_unitario_contagem, produto.custoreal) else produto.custoreal end;

    if anterior.id is null then
      insert into public.inventario_itens (
        id, empresa_id, inventario_id, produto_id, local_captura_id, quantidade_contabilizada,
        forma_contagem, quantidade_informada, fator_conversao, custo_unitario_contagem, lote, data_validade
      ) values (
        item.id, empresa, coleta.id, produto.id, item.local_captura_id, quantidade,
        item.forma_contagem, item.quantidade_informada, item.fator_conversao, custo, lote_contado, item.data_validade
      );
    else
      if (anterior.produto_id, anterior.lote, anterior.data_validade)
        is distinct from (produto.id, lote_contado, item.data_validade) and exists (
          select 1 from public.vencimentos_ciclos
          where empresa_id = empresa and origem = 'Inventário' and item_origem_id = anterior.id
        ) then
        raise exception 'Produto, lote e validade estão vinculados a um ciclo de vencimento.';
      end if;

      update public.inventario_itens set
        produto_id = produto.id, local_captura_id = item.local_captura_id,
        quantidade_contabilizada = quantidade, forma_contagem = item.forma_contagem,
        quantidade_informada = item.quantidade_informada, fator_conversao = item.fator_conversao,
        custo_unitario_contagem = custo, lote = lote_contado, data_validade = item.data_validade,
        status_validade_id = case when anterior.data_validade is distinct from item.data_validade
          then null else anterior.status_validade_id end
      where empresa_id = empresa and inventario_id = coleta.id and id = anterior.id;
    end if;
  end loop;

  if p_acao = 'salvar' and not exists (
    select 1 from public.inventario_itens where empresa_id = empresa and inventario_id = coleta.id
  ) then
    raise exception 'Adicione pelo menos um item antes de salvar.';
  end if;

  update public.inventarios set
    status = case when p_acao = 'salvar' then 'Finalizado' else coleta.status end,
    versao_contagem = versao_contagem + 1
  where empresa_id = empresa and id = coleta.id;
end;
$inventario$;

revoke all on function public.inventario_gravar_contagem(uuid, integer, text, jsonb, uuid[]) from public, anon;
grant execute on function public.inventario_gravar_contagem(uuid, integer, text, jsonb, uuid[]) to authenticated;

notify pgrst, 'reload schema';
commit;

begin;

create table if not exists public.receitas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id),
  nome text not null check (char_length(btrim(nome)) between 1 and 120),
  unidade_final text not null check (unidade_final in ('KG', 'UN')),
  rendimento numeric(11,3) not null check (
    rendimento > 0 and rendimento < 1000000 and (unidade_final = 'KG' or rendimento = trunc(rendimento))
  ),
  descricao_rendimento text not null default '' check (char_length(descricao_rendimento) <= 48),
  outros_custos numeric(12,2) not null default 0 check (outros_custos between 0 and 999999),
  observacoes text not null default '' check (char_length(observacoes) <= 1000),
  revisao integer not null default 1,
  atualizado_em timestamptz not null default now(),
  constraint receitas_empresa_id_key unique (empresa_id, id)
);
create unique index if not exists receitas_empresa_nome_key on public.receitas (empresa_id, lower(nome));

create table if not exists public.receitas_itens (
  empresa_id uuid not null,
  receita_id uuid not null,
  produto_id uuid not null,
  produto_codigo text not null,
  produto_nome text not null,
  ordem integer not null check (ordem between 1 and 60),
  quantidade numeric(12,6) not null check (quantidade > 0 and quantidade < 1000000),
  unidade text not null,
  unidade_custo text not null,
  fator_para_custo numeric not null check (fator_para_custo in (0.001, 1, 1000)),
  custo_unitario numeric check (custo_unitario > 0 and custo_unitario < 1000000),
  custo_na_receita numeric generated always as (round(quantidade * fator_para_custo * custo_unitario, 2)) stored,
  primary key (empresa_id, receita_id, produto_id),
  constraint receitas_itens_receita_fkey foreign key (empresa_id, receita_id)
    references public.receitas(empresa_id, id) on delete cascade,
  constraint receitas_itens_produto_fkey foreign key (empresa_id, produto_id)
    references public.produtos(empresa_id, id)
);
create index if not exists receitas_itens_empresa_produto_idx on public.receitas_itens (empresa_id, produto_id);

alter table public.receitas enable row level security;
alter table public.receitas_itens enable row level security;
revoke all on public.receitas, public.receitas_itens from public, anon, authenticated;

create or replace function grupo_bv.empresa_receitas() returns uuid
language sql stable security definer set search_path = '' as $$
  select ativa.id
  from (select grupo_bv.empresa_ativa() as id) ativa
  where ativa.id is not null and (
    public.bv_admin_autorizado() or exists (
      select 1 from public.usuario_permissoes p
      where p.empresa_id = ativa.id and p.usuario_id = auth.uid()
        and p.modulo_nome = 'Receitas' and p.permitido
    )
  )
$$;
revoke all on function grupo_bv.empresa_receitas() from public, anon;
grant execute on function grupo_bv.empresa_receitas() to authenticated;

grant select on public.receitas, public.receitas_itens to authenticated;
drop policy if exists receitas_da_empresa on public.receitas;
create policy receitas_da_empresa on public.receitas for select to authenticated
  using (empresa_id = (select grupo_bv.empresa_receitas()));
drop policy if exists receitas_itens_da_empresa on public.receitas_itens;
create policy receitas_itens_da_empresa on public.receitas_itens for select to authenticated
  using (empresa_id = (select grupo_bv.empresa_receitas()));

create or replace function grupo_bv.unidade_receita(p_unidade text) returns text
language sql immutable set search_path = '' as $$
  select case u
    when 'KILO' then 'KG' when 'QUILO' then 'KG' when 'K' then 'KG' when 'KGS' then 'KG'
    when 'GR' then 'G' when 'GRAMA' then 'G'
    when 'LT' then 'L' when 'LITRO' then 'L'
    when 'UNID' then 'UN' when 'UNIDADE' then 'UN' when 'UND' then 'UN'
    else u end
  from (select coalesce(nullif(upper(btrim(p_unidade)), ''), 'UN') as u) medida
$$;
revoke all on function grupo_bv.unidade_receita(text) from public, anon, authenticated;

create or replace function grupo_bv.salvar_itens_receita(
  empresa uuid, receita uuid, anterior jsonb, p_itens jsonb
) returns void
language plpgsql set search_path = '' as $$
declare
  linha record;
  produto record;
  unidade_base text;
  custo numeric;
  fator numeric;
  posicao integer := 0;
begin
  for linha in
    select i.*
    from jsonb_array_elements(p_itens) with ordinality as entrada(item, posicao)
    cross join lateral jsonb_to_record(entrada.item)
      as i(produto_id uuid, quantidade numeric, unidade text, atualizar_custo boolean)
    order by entrada.posicao
  loop
    select p.codprod, p.descricao, p.unidade, p.custoreal into produto
    from public.produtos p where p.id = linha.produto_id and p.empresa_id = empresa;
    if not found then
      raise exception 'Um dos ingredientes não pertence ao cadastro da empresa ativa.';
    end if;
    if linha.quantidade is null or not (linha.quantidade > 0 and linha.quantidade < 1000000)
       or linha.quantidade <> round(linha.quantidade, 6) or linha.unidade is null then
      raise exception 'Quantidade ou unidade inválida para %.', produto.descricao;
    end if;

    if not coalesce(linha.atualizar_custo, false) and anterior ? linha.produto_id::text then
      unidade_base := anterior -> linha.produto_id::text ->> 'unidade_custo';
      custo := (anterior -> linha.produto_id::text ->> 'custo_unitario')::numeric;
    else
      unidade_base := grupo_bv.unidade_receita(produto.unidade);
      custo := case when produto.custoreal > 0 and produto.custoreal < 1000000 then produto.custoreal end;
    end if;

    fator := case
      when linha.unidade = unidade_base then 1
      when (unidade_base, linha.unidade) in (('KG','G'), ('L','ML')) then 0.001
      when (unidade_base, linha.unidade) in (('G','KG'), ('ML','L')) then 1000
    end;
    if fator is null then
      raise exception 'A unidade de % mudou no cadastro. Atualize os ingredientes e confira a quantidade.', produto.descricao;
    end if;

    posicao := posicao + 1;
    insert into public.receitas_itens (
      empresa_id, receita_id, produto_id, produto_codigo, produto_nome, ordem,
      quantidade, unidade, unidade_custo, fator_para_custo, custo_unitario
    ) values (
      empresa, receita, linha.produto_id, produto.codprod, produto.descricao, posicao,
      linha.quantidade, linha.unidade, unidade_base, fator, custo
    );
  end loop;
end;
$$;
revoke all on function grupo_bv.salvar_itens_receita(uuid,uuid,jsonb,jsonb)
  from public, anon, authenticated;

create or replace function public.salvar_receita(
  p_id uuid, p_revisao integer, p_nome text, p_unidade_final text, p_rendimento numeric,
  p_descricao_rendimento text, p_outros_custos numeric, p_observacoes text, p_itens jsonb
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  empresa uuid := grupo_bv.empresa_receitas();
  receita uuid := p_id;
  anterior jsonb := '{}'::jsonb;
begin
  if empresa is null then
    raise exception 'Acesso ao módulo Receitas não autorizado.' using errcode = '42501';
  end if;

  if jsonb_typeof(p_itens) is distinct from 'array' then
    raise exception 'Informe os ingredientes da receita.';
  end if;
  if jsonb_array_length(p_itens) not between 1 and 60 then
    raise exception 'Informe de 1 a 60 ingredientes.';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_itens) as i(produto_id uuid)
    group by produto_id having count(*) > 1
  ) then
    raise exception 'Informe cada ingrediente uma única vez.';
  end if;
  if p_rendimento is null or p_rendimento <> round(p_rendimento, 3) or not (p_rendimento > 0 and p_rendimento < 1000000)
     or p_unidade_final not in ('UN', 'KG') or p_unidade_final is null
     or (p_unidade_final = 'UN' and p_rendimento <> trunc(p_rendimento)) then
    raise exception 'Informe um rendimento válido para o produto final.';
  end if;

  if receita is null then
    insert into public.receitas (empresa_id, nome, unidade_final, rendimento, descricao_rendimento, outros_custos, observacoes)
    values (empresa, btrim(p_nome), p_unidade_final, p_rendimento, coalesce(btrim(p_descricao_rendimento), ''),
            coalesce(p_outros_custos, 0), coalesce(btrim(p_observacoes), ''))
    returning id into receita;
  else
    update public.receitas r
    set nome = btrim(p_nome), unidade_final = p_unidade_final, rendimento = p_rendimento,
        descricao_rendimento = coalesce(btrim(p_descricao_rendimento), ''),
        outros_custos = coalesce(p_outros_custos, 0), observacoes = coalesce(btrim(p_observacoes), ''),
        revisao = r.revisao + 1, atualizado_em = now()
    where r.id = receita and r.empresa_id = empresa and r.revisao = p_revisao;
    if not found then
      raise exception 'A receita não está disponível nesta empresa ou foi alterada. Reabra antes de salvar.';
    end if;

    select coalesce(jsonb_object_agg(i.produto_id::text, to_jsonb(i)), '{}'::jsonb)
      into anterior from public.receitas_itens i where i.empresa_id = empresa and i.receita_id = receita;
    delete from public.receitas_itens i where i.empresa_id = empresa and i.receita_id = receita;
  end if;

  perform grupo_bv.salvar_itens_receita(empresa, receita, anterior, p_itens);
  return receita;
exception when unique_violation then
  raise exception 'Já existe uma receita com esse nome nesta empresa ou um ingrediente foi repetido.';
end $$;
revoke all on function public.salvar_receita(uuid,integer,text,text,numeric,text,numeric,text,jsonb) from public, anon;
grant execute on function public.salvar_receita(uuid,integer,text,text,numeric,text,numeric,text,jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;

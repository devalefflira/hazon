begin;
create schema grupo_bv;
revoke all on schema grupo_bv from public;
grant usage on schema grupo_bv to authenticated, service_role;

create table public.empresas (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,
  razao_social text not null,
  nome_fantasia text not null,
  cnpj text not null unique check (cnpj ~ '^[0-9]{14}$'),
  ativa boolean not null default true
);
insert into public.empresas (codigo, razao_social, nome_fantasia, cnpj) values
  ('BV', 'J C MACHADO DIAS LTDA', 'BV DISTRIBUIDORA', '24905673000159'),
  ('MAXXY_FEIRAO', 'J C M DIAS SUPERMERCADOS LTDA', 'MAXXY FEIRAO', '64327326000100'),
  ('MAXXY_EXPRESS', 'J C M DIAS SUPERMERCADOS LTDA', 'Maxxy Express', '64327326000291');

create table public.usuario_empresas (
  usuario_id uuid references public.usuarios(id) on delete cascade,
  empresa_id uuid references public.empresas(id),
  habilitado boolean not null default true,
  padrao boolean not null default false check (not padrao or habilitado),
  primary key (empresa_id, usuario_id)
);
create index usuario_empresas_usuario_idx on public.usuario_empresas (usuario_id);
create unique index usuario_empresas_um_padrao
  on public.usuario_empresas (usuario_id) where padrao;

create table grupo_bv.administradores (
  usuario_id uuid primary key references auth.users(id) on delete cascade
);
revoke all on grupo_bv.administradores from public, anon, authenticated;

-- Todos os cadastros atuais pertencem à BV na base de origem.
-- Preserva vínculos históricos de autores inclusive sem conta Auth ativa.
insert into public.usuario_empresas (usuario_id, empresa_id, habilitado, padrao)
select u.id, e.id, a.id is not null, a.id is not null
from public.usuarios u cross join public.empresas e
left join auth.users a on a.id = u.id
where e.codigo = 'BV';

create function grupo_bv.empresa_ativa() returns uuid
language sql stable security definer set search_path = '' as $$
  select ue.empresa_id
  from public.usuario_empresas ue
  cross join lateral (select nullif(current_setting('request.headers', true), '')::jsonb
                            ->> 'x-hazon-empresa' as id) h
  join public.empresas e on e.id = ue.empresa_id and e.ativa
  where ue.usuario_id = auth.uid() and ue.habilitado
    and ue.empresa_id = case
      when pg_input_is_valid(h.id, 'uuid') then h.id::uuid
    end
$$;

revoke all on function grupo_bv.empresa_ativa() from public, anon;
grant execute on function grupo_bv.empresa_ativa() to authenticated, service_role;

create function grupo_bv.usuario_visivel(p_usuario uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.usuario_empresas ue
    where ue.empresa_id = grupo_bv.empresa_ativa() and ue.usuario_id = p_usuario
  )
$$;
revoke all on function grupo_bv.usuario_visivel(uuid) from public, anon;
grant execute on function grupo_bv.usuario_visivel(uuid) to authenticated;

alter table public.usuario_empresas enable row level security;
alter table public.empresas enable row level security;
revoke all on public.usuario_empresas, public.empresas from public, anon, authenticated;
grant select on public.usuario_empresas, public.empresas to authenticated;
create policy usuario_empresas_proprias on public.usuario_empresas for select to authenticated
  using (usuario_id = (select auth.uid()) and habilitado);
create policy empresas_habilitadas on public.empresas for select to authenticated
  using (ativa and exists (select 1 from public.usuario_empresas ue where ue.empresa_id = empresas.id));

create function public.bv_admin_autorizado() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from grupo_bv.administradores a where a.usuario_id = auth.uid())
$$;
revoke all on function public.bv_admin_autorizado() from public, anon;
grant execute on function public.bv_admin_autorizado() to authenticated;

create function public.bv_definir_empresas(p_usuario uuid, p_empresas uuid[], p_padrao uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.bv_admin_autorizado() then
    raise exception 'Acesso administrativo obrigatório' using errcode = '42501';
  end if;
  perform 1 from public.usuarios u where u.id = p_usuario for update;
  if not found or not exists (select 1 from auth.users a where a.id = p_usuario) then
    raise exception 'Usuário sem cadastro no ERP ou no Auth';
  end if;
  if p_empresas is null or exists (
    select 1 from unnest(p_empresas) as x(id)
    where not exists (select 1 from public.empresas e where e.id = x.id and e.ativa)
  ) or (p_padrao is not null and not (p_padrao = any(p_empresas))) then
    raise exception 'Empresas ou empresa padrão inválidas';
  end if;
  update public.usuario_empresas
  set habilitado = false, padrao = false
  where usuario_id = p_usuario and not (empresa_id = any(p_empresas));
  update public.usuario_empresas
  set padrao = false where usuario_id = p_usuario and padrao;
  insert into public.usuario_empresas (usuario_id, empresa_id, habilitado, padrao)
  select p_usuario, x.id, true, coalesce(x.id = p_padrao, false)
  from (select distinct unnest(p_empresas) as id) x
  on conflict (empresa_id, usuario_id) do update
    set habilitado = true, padrao = excluded.padrao;
end $$;
revoke all on function public.bv_definir_empresas(uuid, uuid[], uuid) from public, anon;
grant execute on function public.bv_definir_empresas(uuid, uuid[], uuid) to authenticated;

do $$
declare
  operacionais text[] := array[
    'almoxarifado_controles', 'almoxarifado_itens', 'avarias', 'categorias_setores',
    'categorias_subsetores', 'clientes', 'conferencia_itens', 'conferencias_mestre',
    'consumo_loja_itens', 'consumo_loja_limites', 'consumo_loja_limites_historico',
    'consumo_loja_mestre', 'cotacoes_fornecedores_vinculados', 'cotacoes_ganhadores',
    'cotacoes_itens_vinculados', 'cotacoes_mestre', 'cotacoes_respostas_itens',
    'encartes_config_empresa', 'encartes_mestre', 'encartes_produtos_imagens', 'encartes_temas',
    'encartes_templates', 'erp_entradas_importacoes', 'erp_entradas_mercadorias', 'fornecedores',
    'inventario_itens', 'inventarios', 'locais_captura', 'mensagens_internas', 'motivos_avaria',
    'motivos_falta', 'notas_falta', 'notificacoes_leituras', 'oferta_itens', 'oferta_layouts',
    'ofertas_mestre', 'orcamento_itens', 'orcamentos_mestre', 'pedido_itens', 'pedidos_mestre',
    'pesquisa_precos_concorrentes', 'pesquisa_precos_itens', 'pesquisa_precos_mestre',
    'produtos', 'recebimento_fases', 'recebimento_fluxos', 'recebimento_fotos',
    'recebimento_pausas', 'ruptura_itens', 'rupturas_auditorias', 'solicitacao_itens',
    'solicitacoes_mestre', 'status_validade', 'tarefa_checklists', 'tarefa_tempos',
    'tarefas_mestre', 'temperatura_afericoes', 'temperatura_equipamentos', 'trocas',
    'unidades_medida', 'usuario_atividade', 'usuario_favoritos', 'usuario_permissoes',
    'vencimentos_controle', 'vendedor_setores', 'vendedores', 'organograma_setores',
    'organograma_colaboradores', 'precificacao_lotes', 'precificacao_itens',
    'precificacao_ajustes', 'auditorias_precificacao', 'auditoria_precificacao_itens',
    'auditoria_margem_parametros', 'auditoria_margem_config', 'vencimentos_ciclos',
    'vencimentos_acoes'
  ];
  globais text[] := array['usuarios', 'perfis', 'modulos', 'perfil_modulos',
                          'perfis_permissoes', 'web_push_subscriptions'];
  bv uuid := (select id from public.empresas where codigo = 'BV');
  t text;
  p record;
  c record;
  regra text;
begin
  -- Falha em vez de deixar tabelas desconhecidas expostas.
  select string_agg(tablename, ', ' order by tablename) into t
  from pg_tables where schemaname = 'public'
    and not (tablename = any(operacionais || globais || array['empresas','usuario_empresas']));
  if t is not null then raise exception 'Classifique as tabelas adicionais: %', t; end if;

  foreach t in array operacionais loop
    execute format('alter table public.%I add column empresa_id uuid', t);
    execute format('update public.%I set empresa_id = $1', t) using bv;
    execute format('alter table public.%I alter column empresa_id set not null,
      alter column empresa_id set default grupo_bv.empresa_ativa(),
      add constraint bv_empresa_fkey foreign key (empresa_id) references public.empresas(id)', t);
    if exists (select 1 from information_schema.columns i
               where i.table_schema='public' and i.table_name=t
                 and i.column_name='id' and i.udt_name='uuid') then
      execute format('alter table public.%I add constraint %I unique (empresa_id,id)', t, 'bv_'||t||'_eid_key');
    else
      execute format('create index on public.%I (empresa_id)', t);
    end if;
  end loop;

  -- Mantém tokens globais. Chaves de negócio passam a ser únicas por empresa.
  for c in
    select n.relname as tabela, co.conname, pg_get_constraintdef(co.oid) as ddl
    from pg_constraint co join pg_class n on n.oid=co.conrelid
    where n.relnamespace='public'::regnamespace and n.relname=any(operacionais)
      and co.contype='u' and co.conname <> ('bv_'||n.relname||'_eid_key')
      and pg_get_constraintdef(co.oid) !~ '\mtoken_acesso\M'
  loop
    execute format('alter table public.%I drop constraint %I, add constraint %I %s',
      c.tabela, c.conname, c.conname,
      regexp_replace(c.ddl, '^(UNIQUE( NULLS NOT DISTINCT)? \()', '\1empresa_id, '));
  end loop;

  -- Índices únicos independentes, preservando a definição original.
  for c in
    select n.relname as tabela, ix.relname as indice, pg_get_indexdef(i.indexrelid) as ddl
    from pg_index i join pg_class n on n.oid=i.indrelid
    join pg_class ix on ix.oid=i.indexrelid
    where n.relnamespace='public'::regnamespace and n.relname=any(operacionais)
      and i.indisunique and not i.indisprimary
      and not exists (select 1 from pg_constraint co where co.conindid=i.indexrelid and co.contype in ('p','u','x'))
      and pg_get_indexdef(i.indexrelid) !~ '\m(empresa_id|token_acesso)\M'
  loop
    if position(' USING btree (' in c.ddl)=0 then
      raise exception 'Revise o índice único %', c.indice;
    end if;
    execute format('drop index public.%I', c.indice);
    execute replace(c.ddl, ' USING btree (', ' USING btree (empresa_id, ');
  end loop;

  alter table public.auditoria_margem_config drop constraint auditoria_margem_config_pkey,
    add primary key (empresa_id,id);
  alter table public.usuario_atividade drop constraint usuario_atividade_pkey,
    add primary key (empresa_id,usuario_id);
  alter table public.usuario_favoritos drop constraint usuario_favoritos_pkey,
    add primary key (empresa_id,usuario_id,caminho);

  -- Referências lógicas ausentes no DDL de origem.
  for c in select * from (values
    ('cotacoes_respostas_itens','produto_id','produtos'),
    ('pedido_itens','produto_id','produtos'),
    ('erp_entradas_mercadorias','importacao_id','erp_entradas_importacoes'),
    ('notas_falta','setor_id','categorias_setores'),
    ('notas_falta','subsetor_id','categorias_subsetores'),
    ('usuario_atividade','usuario_id','usuarios'),
    ('usuario_favoritos','usuario_id','usuarios')
  ) as v(filha,coluna,pai)
  loop
    if not exists (
      select 1 from pg_constraint co join pg_attribute a
        on a.attrelid=co.conrelid and co.conkey=array[a.attnum]
      where co.contype='f' and co.conrelid=to_regclass('public.'||c.filha)
        and co.confrelid=to_regclass('public.'||c.pai) and a.attname=c.coluna
    ) then
      execute format('alter table public.%I add constraint %I foreign key (%I) references public.%I(id)',
        c.filha, 'bv_ref_'||c.coluna, c.coluna, c.pai);
    end if;
  end loop;

  -- FKs de escopo adicionais, mantendo as ações das FKs originais.
  for c in
    select co.oid, f.relname as filha, a.attname as coluna, n.relname as pai,
           b.attname as chave
    from pg_constraint co join pg_class f on f.oid=co.conrelid
    join pg_class n on n.oid=co.confrelid
    left join pg_attribute a on a.attrelid=f.oid and co.conkey=array[a.attnum]
    left join pg_attribute b on b.attrelid=n.oid and co.confkey=array[b.attnum]
    where co.contype='f' and f.relnamespace='public'::regnamespace
      and n.relnamespace='public'::regnamespace and f.relname=any(operacionais)
      and (n.relname=any(operacionais) or n.relname='usuarios')
  loop
    if c.coluna is null or c.chave is distinct from 'id' then
      raise exception 'Revise a FK % da tabela %', c.oid, c.filha;
    end if;
    execute format('alter table public.%I add constraint %I foreign key (empresa_id,%I)
      references public.%I(empresa_id,%I) deferrable initially deferred',
      c.filha, 'bv_escopo_'||c.oid, c.coluna,
      case when c.pai='usuarios' then 'usuario_empresas' else c.pai end,
      case when c.pai='usuarios' then 'usuario_id' else 'id' end);
  end loop;

  -- Substitui as políticas legadas das tabelas de aplicação.
  foreach t in array operacionais || globais loop
    execute format('alter table public.%I enable row level security', t);
    for p in select policyname from pg_policies where schemaname='public' and tablename=t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('revoke all on public.%I from public, anon, authenticated', t);

    if t='usuarios' then
      execute 'grant select (id,nome,setor,email,perfil_id,created_at,updated_at) on public.usuarios to authenticated';
      execute 'revoke select (senha_hash), update (perfil_id) on public.usuarios from public, anon, authenticated';
      execute 'create policy bv_usuarios on public.usuarios for select to authenticated using
        (id=(select auth.uid()) or grupo_bv.usuario_visivel(id))';
    elsif t='web_push_subscriptions' then
      execute format('grant select, insert, update, delete on public.%I to authenticated', t);
      execute format('create policy bv_dispositivos on public.%I for all to authenticated
        using (usuario_id=(select auth.uid())) with check (usuario_id=(select auth.uid()))', t);
    elsif t=any(globais) then
      execute format('grant select on public.%I to authenticated', t);
      execute format('create policy bv_referencia on public.%I for select to authenticated using (true)', t);
    else
      regra := 'empresa_id=(select grupo_bv.empresa_ativa())';
      if t=any(array['usuario_permissoes','notificacoes_leituras','usuario_atividade','usuario_favoritos']) then
        regra := regra || ' and usuario_id=(select auth.uid())';
      end if;
      if t='usuario_permissoes' then
        execute format('grant select on public.%I to authenticated', t);
        execute format('create policy bv_modulos on public.%I for select to authenticated using (%s)', t, regra);
      else
        execute format('grant select, insert, update, delete on public.%I to authenticated', t);
        execute format('create policy bv_escopo on public.%I for all to authenticated using (%s) with check (%s)',
          t, regra, regra);
      end if;
    end if;
  end loop;
end $$;

-- O aviso de vencimento usa upsert pelo item e pelo usuário.
create unique index if not exists bv_notificacoes_leituras_item_key
  on public.notificacoes_leituras (empresa_id,item_id,usuario_id);

-- Vínculo polimórfico dos ciclos: valida a origem no momento da associação.
create function grupo_bv.validar_origem_vencimento() returns trigger
language plpgsql set search_path = '' as $$
declare
  tabela text;
  origem_valida boolean;
begin
  tabela := case new.origem
    when 'Vencimentos' then 'vencimentos_controle'
    when 'Inventário' then 'inventario_itens'
    when 'Conf. Cega' then 'conferencia_itens'
  end;
  if tabela is not null then
    execute format('select true from public.%I where id=$1 and empresa_id=$2 for key share', tabela)
      into origem_valida using new.item_origem_id,new.empresa_id;
  end if;
  if origem_valida is not true then
    raise exception 'Origem de vencimento inválida para esta empresa' using errcode = '23503';
  end if;
  return new;
end $$;
create trigger bv_origem_vencimento before insert or update of origem,item_origem_id,empresa_id
on public.vencimentos_ciclos for each row execute function grupo_bv.validar_origem_vencimento();

-- Fecha APIs alternativas legadas até serem revisadas. As quatro RPCs abaixo
-- e a consulta de autorização administrativa são reabertas explicitamente.
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as assinatura from pg_proc p
           where p.pronamespace='public'::regnamespace and p.prokind='f'
             and p.proname not in ('bv_admin_autorizado','bv_definir_empresas')
             and not exists (select 1 from pg_depend d where d.classid='pg_proc'::regclass
                             and d.objid=p.oid and d.deptype='e')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.assinatura);
  end loop;
  for r in select c.relname from pg_class c
           where c.relnamespace='public'::regnamespace and c.relkind in ('v','m')
  loop
    execute format('revoke all on public.%I from public, anon, authenticated', r.relname);
  end loop;
end $$;

create or replace function public.cotacao_publica_obter(p_token text) returns json
language plpgsql stable security definer set search_path = '' as $$
declare v record;
begin
  select c.*, f.nome_fantasia into v
  from public.cotacoes_fornecedores_vinculados c
  join public.empresas e on e.id=c.empresa_id and e.ativa
  join public.fornecedores f on (f.empresa_id,f.id)=(c.empresa_id,c.fornecedor_id)
  where c.token_acesso=case when pg_input_is_valid(p_token,'uuid') then p_token::uuid end
    and (c.respondido_em is not null or c.token_validade>now());
  if not found then raise exception 'Link comercial inativo ou expirado'; end if;
  return json_build_object('fornecedor_nome',v.nome_fantasia,'respondido_em',v.respondido_em,
    'prazo_entrega_dias',v.prazo_entrega_dias,'condicoes_pagamento',v.condicoes_pagamento,
    'itens',coalesce((
      select json_agg(json_build_object('id',p.id,'descricao',p.descricao,
        'codigo_barras',p.codbarra,'unidade_medida',coalesce(p.unidade,'UN')) order by p.descricao)
      from public.produtos p where p.empresa_id=v.empresa_id and exists (
        select 1 from public.cotacoes_itens_vinculados i
        join public.notas_falta n on (n.empresa_id,n.id)=(i.empresa_id,i.nota_falta_id)
        where i.empresa_id=v.empresa_id and i.cotacao_mestre_id=v.cotacao_mestre_id
          and n.produto_id=p.id)
    ),'[]'::json));
end $$;

create or replace function public.cotacao_publica_responder(
  p_token text,p_prazo_entrega_dias integer,p_condicoes_pagamento text,p_respostas json
) returns void language plpgsql security definer set search_path = '' as $$
declare v public.cotacoes_fornecedores_vinculados%rowtype;
begin
  select c.* into v from public.cotacoes_fornecedores_vinculados c
  join public.empresas e on e.id=c.empresa_id and e.ativa
  where c.token_acesso=case when pg_input_is_valid(p_token,'uuid') then p_token::uuid end
  for update of c;
  if not found or v.token_validade<=now() or v.respondido_em is not null then
    raise exception 'Link comercial inativo, expirado ou já respondido';
  end if;
  if coalesce(p_prazo_entrega_dias,0)<=0 or coalesce(btrim(p_condicoes_pagamento),'')=''
     or json_typeof(p_respostas) is distinct from 'array' then
    raise exception 'Informe prazo, condições e preços';
  end if;
  if json_array_length(p_respostas)=0 or exists (
    select 1 from json_array_elements(p_respostas) x
    where not (case when json_typeof(x->'preco_ofertado')='number'
                    then (x->>'preco_ofertado')::numeric>0 else false end)
       or not exists (
         select 1 from public.cotacoes_itens_vinculados i
         join public.notas_falta n on (n.empresa_id,n.id)=(i.empresa_id,i.nota_falta_id)
         where i.empresa_id=v.empresa_id and i.cotacao_mestre_id=v.cotacao_mestre_id
           and n.produto_id::text=x->>'produto_id')
  ) or exists (
    select 1 from json_array_elements(p_respostas) x group by x->>'produto_id' having count(*)>1
  ) then raise exception 'Itens ou preços inválidos para a cotação'; end if;
  insert into public.cotacoes_respostas_itens (empresa_id,cotacao_fornecedor_id,produto_id,preco_ofertado)
  select v.empresa_id,v.id,(x->>'produto_id')::uuid,(x->>'preco_ofertado')::numeric
  from json_array_elements(p_respostas) x;
  update public.cotacoes_fornecedores_vinculados
  set prazo_entrega_dias=p_prazo_entrega_dias,condicoes_pagamento=btrim(p_condicoes_pagamento),respondido_em=now()
  where (empresa_id,id)=(v.empresa_id,v.id);
end $$;

create or replace function public.pedido_publico_obter(p_token text) returns json
language plpgsql stable security definer set search_path = '' as $$
declare v record;
begin
  select p.*,f.nome_fantasia into v from public.pedidos_mestre p
  join public.empresas e on e.id=p.empresa_id and e.ativa
  join public.fornecedores f on (f.empresa_id,f.id)=(p.empresa_id,p.fornecedor_id)
  where p.token_acesso=case when pg_input_is_valid(p_token,'uuid') then p_token::uuid end
    and p.status in ('Pendente Confirmação Vendedor','Pedido Feito');
  if not found then raise exception 'Ordem de compra inativa ou inexistente'; end if;
  return json_build_object('id',v.id,'codigo_customizado',v.codigo_customizado,
    'status',v.status,'fornecedor_nome',v.nome_fantasia,'itens',coalesce((
      select json_agg(json_build_object('id',i.id,'produto_descricao',p.descricao,
        'produto_unidade_medida',coalesce(p.unidade,'UN'),'preco_unitario',i.preco_unitario,
        'quantidade_solicitada',i.quantidade_solicitada) order by p.descricao)
      from public.pedido_itens i
      join public.produtos p on (p.empresa_id,p.id)=(i.empresa_id,i.produto_id)
      where i.empresa_id=v.empresa_id and i.pedido_mestre_id=v.id and v.status<>'Pedido Feito'
    ),'[]'::json));
end $$;

create or replace function public.pedido_publico_formalizar(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.pedidos_mestre p
  set status='Pedido Feito',formalizado_em=now(),updated_at=now()
  from public.empresas e
  where e.id=p.empresa_id and e.ativa
    and p.token_acesso=case when pg_input_is_valid(p_token,'uuid') then p_token::uuid end
    and p.status='Pendente Confirmação Vendedor';
  if not found then raise exception 'Pedido inválido, inativo ou já formalizado'; end if;
end $$;

revoke all on function public.cotacao_publica_obter(text),
  public.cotacao_publica_responder(text,integer,text,json), public.pedido_publico_obter(text),
  public.pedido_publico_formalizar(text) from public;
grant execute on function public.cotacao_publica_obter(text),
  public.cotacao_publica_responder(text,integer,text,json), public.pedido_publico_obter(text),
  public.pedido_publico_formalizar(text) to anon,authenticated;

grant select,insert,update,delete on public.empresas,public.usuario_empresas to service_role;
notify pgrst, 'reload schema';
commit;

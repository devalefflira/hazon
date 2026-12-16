begin;

create table if not exists public.osa_enderecos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default grupo_bv.empresa_ativa() references public.empresas(id),
  loja text not null check (loja = upper(btrim(loja)) and char_length(loja) between 1 and 80),
  codigo text not null check (codigo ~ '^[A-Z0-9][A-Z0-9-]{0,39}$'),
  area text not null check (char_length(btrim(area)) between 1 and 120),
  ambiente text not null check (ambiente in ('venda','deposito')),
  tipo text not null check (tipo in ('Gôndola','Rack','Ponta','Palete','Ilha','Expositor','Refrigerador','Outro')),
  corredor text, lado text, estrutura text not null check (btrim(estrutura) <> ''),
  posicao text, referencia text, ativo boolean not null default true,
  unique (empresa_id, id), unique (empresa_id, loja, codigo)
);

create table if not exists public.osa_mix (
  empresa_id uuid not null default grupo_bv.empresa_ativa(),
  endereco_id uuid not null,
  produto_id uuid not null references public.produtos(id),
  ordem integer not null default 1 check (ordem > 0),
  minimo numeric check (minimo >= 0 and minimo < 1e12),
  exposicao text not null default 'principal' check (exposicao in ('principal','extra')),
  inicio date, fim date,
  ativo boolean not null default true,
  primary key (empresa_id, endereco_id, produto_id),
  foreign key (empresa_id, endereco_id) references public.osa_enderecos(empresa_id,id),
  check (fim is null or inicio is null or fim >= inicio)
);

create table if not exists public.osa_posicoes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id),
  loja text not null,
  referencia timestamptz not null check (isfinite(referencia)),
  arquivo text not null,
  total_esperado integer not null check (total_esperado between 1 and 100000),
  autor uuid not null,
  criado_em timestamptz not null default now(),
  publicado_em timestamptz,
  unique (empresa_id,id)
);
create unique index if not exists osa_posicoes_publicadas on public.osa_posicoes (empresa_id,loja,referencia) where publicado_em is not null;

create table if not exists public.osa_saldos (
  empresa_id uuid not null,
  posicao_id uuid not null,
  produto_id uuid not null references public.produtos(id),
  local text not null default '',
  saldo numeric not null check (abs(saldo) < 1e12),
  primary key (empresa_id,posicao_id,produto_id,local),
  foreign key (empresa_id,posicao_id) references public.osa_posicoes(empresa_id,id) on delete cascade
);

create table if not exists public.osa_rondas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null,
  endereco_id uuid not null,
  loja text not null,
  endereco_codigo text not null,
  endereco_area text not null,
  autor uuid not null,
  criado_em timestamptz not null default now(),
  concluido_em timestamptz,
  unique (empresa_id,id),
  foreign key (empresa_id,endereco_id) references public.osa_enderecos(empresa_id,id)
);
create unique index if not exists osa_ronda_aberta on public.osa_rondas (empresa_id,endereco_id) where concluido_em is null;
create index if not exists osa_ronda_periodo on public.osa_rondas (empresa_id,loja,criado_em desc);

create table if not exists public.osa_checagens (
  empresa_id uuid not null,
  ronda_id uuid not null,
  produto_id uuid not null references public.produtos(id),
  codigo text not null, descricao text not null, unidade text,
  esperado boolean not null default true,
  ordem integer not null default 1,
  minimo numeric, exposicao text,
  resultado text check (resultado in ('disponivel','baixo','vazio','fora_local','fora_mix')),
  quantidade numeric check (quantidade >= 0 and quantidade < 1e12),
  verificado_em timestamptz, verificado_por uuid,
  primary key (empresa_id,ronda_id,produto_id),
  foreign key (empresa_id,ronda_id) references public.osa_rondas(empresa_id,id),
  check (resultado is null or (esperado and resultado <> 'fora_mix') or (not esperado and resultado = 'fora_mix'))
);

create table if not exists public.osa_ocorrencias (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null,
  endereco_id uuid not null,
  produto_id uuid not null references public.produtos(id),
  loja text not null,
  tipo text not null check (tipo in ('baixo','vazio','fora_local','fora_mix')),
  estado text not null default 'aberta' check (estado in (
    'aberta','tratamento','reposicao','divergencia','abastecimento','verificacao','resolvida','retirada'
  )),
  prioridade text not null default 'normal' check (prioridade in ('normal','alta','urgente')),
  responsavel text,
  prazo timestamptz,
  saldo_erp numeric, referencia_erp timestamptz,
  deteccao_em timestamptz not null default now(),
  ultima_observacao_em timestamptz not null default now(),
  encerrado_em timestamptz,
  revisao integer not null default 0,
  unique (empresa_id,id),
  foreign key (empresa_id,endereco_id) references public.osa_enderecos(empresa_id,id)
);
create unique index if not exists osa_ocorrencia_aberta on public.osa_ocorrencias (empresa_id,endereco_id,produto_id)
  where encerrado_em is null;
create index if not exists osa_ocorrencias_periodo on public.osa_ocorrencias (empresa_id,loja,deteccao_em desc);

create table if not exists public.osa_eventos (
  id bigint generated always as identity primary key,
  empresa_id uuid not null,
  ocorrencia_id uuid not null,
  autor uuid not null,
  criado_em timestamptz not null default now(),
  acao text not null,
  detalhe text,
  local_verificado text,
  quantidade numeric,
  foreign key (empresa_id,ocorrencia_id) references public.osa_ocorrencias(empresa_id,id)
);
create index if not exists osa_eventos_ocorrencia on public.osa_eventos (empresa_id,ocorrencia_id,id);

do $politicas$
declare tabela text;
begin
  foreach tabela in array array['osa_enderecos','osa_mix','osa_posicoes','osa_saldos','osa_rondas','osa_checagens','osa_ocorrencias','osa_eventos'] loop
    execute format('alter table public.%I enable row level security', tabela);
    execute format('revoke all on public.%I from public, anon, authenticated', tabela);
    execute format('grant select on public.%I to authenticated', tabela);
    execute format('drop policy if exists osa_leitura on public.%I', tabela);
    execute format('create policy osa_leitura on public.%I for select to authenticated using (empresa_id = (select grupo_bv.empresa_ativa()))', tabela);
  end loop;
  foreach tabela in array array['osa_enderecos','osa_mix'] loop
    execute format('grant insert, update on public.%I to authenticated', tabela);
    execute format('drop policy if exists osa_inserir on public.%I', tabela);
    execute format('drop policy if exists osa_editar on public.%I', tabela);
    execute format('create policy osa_inserir on public.%I for insert to authenticated with check (empresa_id = (select grupo_bv.empresa_ativa()))', tabela);
    execute format('create policy osa_editar on public.%I for update to authenticated using (empresa_id = (select grupo_bv.empresa_ativa())) with check (empresa_id = (select grupo_bv.empresa_ativa()))', tabela);
  end loop;
  -- Evita transferir endereços e seus registros históricos entre lojas.
  revoke update on public.osa_enderecos from authenticated;
  grant update (codigo,area,ambiente,tipo,corredor,lado,estrutura,posicao,referencia,ativo) on public.osa_enderecos to authenticated;
end;
$politicas$;

create or replace function grupo_bv.osa_empresa() returns uuid
language plpgsql stable set search_path = ''
as $empresa$
declare empresa uuid := grupo_bv.empresa_ativa();
begin
  if empresa is null or auth.uid() is null then
    raise exception 'Selecione uma empresa habilitada.' using errcode = '42501';
  end if;
  return empresa;
end;
$empresa$;
revoke all on function grupo_bv.osa_empresa() from public, anon, authenticated;

create or replace function public.osa_abrir_ronda(p_endereco uuid) returns uuid
language plpgsql security definer set search_path = ''
as $ronda$
declare
  empresa uuid := grupo_bv.osa_empresa();
  endereco public.osa_enderecos%rowtype;
  ronda uuid;
  hoje date := (now() at time zone 'America/Fortaleza')::date;
begin
  select * into endereco from public.osa_enderecos
    where empresa_id = empresa and id = p_endereco and ativo and ambiente = 'venda' for update;
  if not found then raise exception 'Endereço de venda ativo não encontrado.'; end if;
  select id into ronda from public.osa_rondas where empresa_id = empresa and endereco_id = p_endereco and concluido_em is null;
  if found then return ronda; end if;
  insert into public.osa_rondas (empresa_id,endereco_id,loja,endereco_codigo,endereco_area,autor)
  values (empresa,p_endereco,endereco.loja,endereco.codigo,endereco.area,auth.uid()) returning id into ronda;
  insert into public.osa_checagens (empresa_id,ronda_id,produto_id,codigo,descricao,unidade,ordem,minimo,exposicao)
    select empresa,ronda,p.id,p.codprod,p.descricao,p.unidade,m.ordem,m.minimo,m.exposicao
    from public.osa_mix m join public.produtos p on p.id=m.produto_id
    where m.empresa_id=empresa and m.endereco_id=p_endereco and m.ativo
      and (m.inicio is null or m.inicio <= hoje) and (m.fim is null or m.fim >= hoje);
  if not found then raise exception 'Este endereço está sem mix ativo para conferir.'; end if;
  return ronda;
end;
$ronda$;

create or replace function public.osa_fechar_ronda(p_ronda uuid) returns void
language plpgsql security definer set search_path = ''
as $fechar$
declare empresa uuid := grupo_bv.osa_empresa();
begin
  update public.osa_rondas set concluido_em=now()
    where empresa_id=empresa and id=p_ronda and concluido_em is null;
  if not found then raise exception 'Ronda aberta não encontrada.'; end if;
end;
$fechar$;

create or replace function grupo_bv.osa_observar(p_ronda public.osa_rondas, p_produto uuid, p_resultado text) returns void
language plpgsql set search_path = ''
as $observar$
declare
  ocorrencia uuid;
  posicao uuid;
  referencia timestamptz;
  saldo numeric;
begin
  if p_resultado in ('baixo','vazio','fora_local','fora_mix') then
    select p.id, p.referencia into posicao, referencia from public.osa_posicoes p
      where p.empresa_id=p_ronda.empresa_id and p.loja=p_ronda.loja and p.publicado_em is not null
      order by p.referencia desc limit 1;
    select sum(s.saldo) into saldo from public.osa_saldos s
      where s.empresa_id=p_ronda.empresa_id and s.posicao_id=posicao and s.produto_id=p_produto;
    insert into public.osa_ocorrencias (
      empresa_id,endereco_id,produto_id,loja,tipo,saldo_erp,referencia_erp
    ) values (
      p_ronda.empresa_id,p_ronda.endereco_id,p_produto,p_ronda.loja,p_resultado,saldo,referencia
    )
    on conflict (empresa_id,endereco_id,produto_id) where encerrado_em is null
      do update set ultima_observacao_em=now(), tipo=excluded.tipo
    returning id into ocorrencia;
  else
    select id into ocorrencia from public.osa_ocorrencias where empresa_id=p_ronda.empresa_id
      and endereco_id=p_ronda.endereco_id and produto_id=p_produto and encerrado_em is null;
  end if;
  if ocorrencia is not null then
    insert into public.osa_eventos (empresa_id,ocorrencia_id,autor,acao,detalhe)
      values (p_ronda.empresa_id,ocorrencia,auth.uid(),'observacao',p_resultado);
  end if;
end;
$observar$;
revoke all on function grupo_bv.osa_observar(public.osa_rondas,uuid,text) from public, anon, authenticated;

create or replace function public.osa_checar(p_ronda uuid, p_produto uuid, p_resultado text, p_quantidade numeric default null) returns void
language plpgsql security definer set search_path = ''
as $checar$
declare
  empresa uuid := grupo_bv.osa_empresa();
  ronda public.osa_rondas%rowtype;
begin
  select * into ronda from public.osa_rondas where empresa_id=empresa and id=p_ronda and concluido_em is null for update;
  if not found then raise exception 'Ronda aberta não encontrada.'; end if;
  if p_resultado is null or p_resultado not in ('disponivel','baixo','vazio','fora_local','fora_mix')
    or (p_resultado='vazio' and coalesce(p_quantidade,0) <> 0) then
    raise exception 'Resultado da conferência inválido.';
  end if;

  if p_resultado='fora_mix' then
    insert into public.osa_checagens (
      empresa_id,ronda_id,produto_id,codigo,descricao,unidade,esperado,ordem,resultado,quantidade,verificado_em,verificado_por
    ) select empresa,p_ronda,p.id,p.codprod,p.descricao,p.unidade,false,2147483647,p_resultado,p_quantidade,now(),auth.uid()
      from public.produtos p where p.id=p_produto
    on conflict (empresa_id,ronda_id,produto_id) do update
      set quantidade=excluded.quantidade, verificado_em=now(), verificado_por=auth.uid()
      where not osa_checagens.esperado;
  else
    update public.osa_checagens set resultado=p_resultado,
      quantidade=case when p_resultado='vazio' then 0 else p_quantidade end,
      verificado_em=now(), verificado_por=auth.uid()
    where empresa_id=empresa and ronda_id=p_ronda and produto_id=p_produto and esperado;
  end if;
  if not found then raise exception 'Produto não corresponde ao mix desta ronda.'; end if;
  perform grupo_bv.osa_observar(ronda,p_produto,p_resultado);
end;
$checar$;

create or replace function public.osa_tratar(
  p_id uuid, p_revisao integer, p_acao text, p_detalhe text default null,
  p_local text default null, p_quantidade numeric default null, p_responsavel text default null,
  p_prazo timestamptz default null, p_prioridade text default null
) returns void
language plpgsql security definer set search_path = ''
as $tratar$
declare
  empresa uuid := grupo_bv.osa_empresa();
  item public.osa_ocorrencias%rowtype;
  destino text;
  detalhe text := nullif(btrim(p_detalhe),'');
  localizado text := nullif(btrim(p_local),'');
begin
  select * into item from public.osa_ocorrencias where empresa_id=empresa and id=p_id and encerrado_em is null for update;
  if not found then raise exception 'Ocorrência aberta não encontrada.'; end if;
  if item.revisao is distinct from p_revisao then raise exception 'A ocorrência mudou. Atualize a lista.' using errcode='40001'; end if;
  if p_quantidade is not null and (p_quantidade < 0 or p_quantidade >= 1e12) then raise exception 'Quantidade inválida.'; end if;
  destino := case
    when p_acao='atribuir' then case when item.estado='aberta' then 'tratamento' else item.estado end
    when p_acao='localizar' and localizado is not null then 'reposicao'
    when p_acao='outro_ponto' and localizado is not null then 'reposicao'
    when p_acao='divergencia' and localizado is not null and detalhe is not null then 'divergencia'
    when p_acao='abastecer' and detalhe is not null then 'abastecimento'
    when p_acao='repor' and p_quantidade > 0 then 'verificacao'
    when p_acao='verificar' and item.estado='verificacao' then 'resolvida'
    when p_acao='conferir_disponivel' and detalhe is not null then 'resolvida'
    when p_acao='retirar_mix' and detalhe is not null then 'retirada'
  end;
  if destino is null then raise exception 'Preencha os dados exigidos para esta ação.'; end if;
  if p_acao='atribuir' and nullif(btrim(p_responsavel),'') is null then raise exception 'Indique o responsável.'; end if;
  if p_acao='retirar_mix' then
    update public.osa_mix set ativo=false where empresa_id=empresa and endereco_id=item.endereco_id and produto_id=item.produto_id;
  end if;
  update public.osa_ocorrencias set estado=destino,revisao=revisao+1,
    encerrado_em=case when destino in ('resolvida','retirada') then now() end,
    responsavel=case when p_acao='atribuir' then btrim(p_responsavel) else responsavel end,
    prazo=case when p_acao='atribuir' then p_prazo else prazo end,
    prioridade=coalesce(p_prioridade,prioridade)
    where empresa_id=empresa and id=p_id;
  insert into public.osa_eventos (empresa_id,ocorrencia_id,autor,acao,detalhe,local_verificado,quantidade)
    values (empresa,p_id,auth.uid(),p_acao,detalhe,localizado,p_quantidade);
end;
$tratar$;

create or replace function public.osa_iniciar_posicao(p_loja text, p_referencia timestamptz, p_arquivo text, p_total integer) returns uuid
language plpgsql security definer set search_path = ''
as $iniciar$
declare empresa uuid := grupo_bv.osa_empresa(); posicao uuid;
begin
  if p_referencia is null or not isfinite(p_referencia) or p_referencia > now() then
    raise exception 'Informe a data e hora da posição já emitida.';
  end if;
  if not exists (select 1 from public.osa_enderecos where empresa_id=empresa and loja=p_loja) then
    raise exception 'Loja não encontrada na empresa ativa.';
  end if;
  insert into public.osa_posicoes (empresa_id,loja,referencia,arquivo,total_esperado,autor)
    values (empresa,p_loja,p_referencia,left(p_arquivo,255),p_total,auth.uid()) returning id into posicao;
  return posicao;
end;
$iniciar$;

create or replace function public.osa_gravar_saldos(p_posicao uuid, p_linhas jsonb) returns void
language plpgsql security definer set search_path = ''
as $saldos$
declare empresa uuid := grupo_bv.osa_empresa(); gravadas integer;
begin
  perform 1 from public.osa_posicoes where empresa_id=empresa and id=p_posicao and autor=auth.uid() and publicado_em is null for update;
  if not found then raise exception 'Importação aberta não encontrada.'; end if;
  if jsonb_typeof(p_linhas) is distinct from 'array' or jsonb_array_length(p_linhas) not between 1 and 1000 then
    raise exception 'Envie entre 1 e 1000 linhas por lote.';
  end if;
  insert into public.osa_saldos (empresa_id,posicao_id,produto_id,local,saldo)
    select empresa,p_posicao,p.id,coalesce(l.local,''),l.saldo
    from jsonb_to_recordset(p_linhas) as l(codigo text,local text,saldo numeric)
    join public.produtos p on p.codprod=l.codigo
  on conflict (empresa_id,posicao_id,produto_id,local) do update set saldo=excluded.saldo;
  get diagnostics gravadas = row_count;
  if gravadas <> jsonb_array_length(p_linhas) then raise exception 'O lote contém códigos ausentes no catálogo.'; end if;
end;
$saldos$;

create or replace function public.osa_finalizar_posicao(p_posicao uuid, p_cancelar boolean default false) returns void
language plpgsql security definer set search_path = ''
as $publicar$
declare empresa uuid := grupo_bv.osa_empresa(); posicao public.osa_posicoes%rowtype;
begin
  select * into posicao from public.osa_posicoes where empresa_id=empresa and id=p_posicao
    and autor=auth.uid() and publicado_em is null for update;
  if not found then raise exception 'Importação aberta não encontrada.'; end if;
  if p_cancelar then
    delete from public.osa_posicoes where empresa_id=empresa and id=p_posicao;
    return;
  end if;
  if posicao.total_esperado <> (select count(*) from public.osa_saldos where empresa_id=empresa and posicao_id=p_posicao) then
    raise exception 'A posição está incompleta. Confira a importação.';
  end if;
  if exists (
    select 1 from public.osa_saldos s where s.empresa_id=empresa and s.posicao_id=p_posicao
    group by s.produto_id having bool_or(s.local='') and bool_or(s.local<>'')
  ) then raise exception 'O mesmo produto tem saldo total e saldo por local na planilha.'; end if;
  update public.osa_posicoes set publicado_em=now() where empresa_id=empresa and id=p_posicao;
end;
$publicar$;

do $acessos$
declare assinatura text;
begin
  foreach assinatura in array array[
    'osa_abrir_ronda(uuid)','osa_fechar_ronda(uuid)','osa_checar(uuid,uuid,text,numeric)',
    'osa_tratar(uuid,integer,text,text,text,numeric,text,timestamptz,text)',
    'osa_iniciar_posicao(text,timestamptz,text,integer)','osa_gravar_saldos(uuid,jsonb)','osa_finalizar_posicao(uuid,boolean)'
  ] loop
    execute 'revoke all on function public.' || assinatura || ' from public, anon';
    execute 'grant execute on function public.' || assinatura || ' to authenticated';
  end loop;
end;
$acessos$;

notify pgrst, 'reload schema';
commit;

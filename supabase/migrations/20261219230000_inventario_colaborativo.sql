begin;

create table grupo_bv.inventario_presencas (
  empresa_id uuid not null,
  usuario_id uuid not null references public.usuarios(id) on delete cascade,
  sessao_id uuid not null,
  inventario_id uuid references public.inventarios(id) on delete cascade,
  vista_em timestamptz not null,
  primary key (empresa_id, usuario_id, sessao_id)
);

create index inventario_presencas_empresa_coleta_idx
  on grupo_bv.inventario_presencas (empresa_id, inventario_id, vista_em);
create index inventario_presencas_vista_idx
  on grupo_bv.inventario_presencas (vista_em);

alter table grupo_bv.inventario_presencas enable row level security;
revoke all on grupo_bv.inventario_presencas from public, anon, authenticated;

create function public.inventario_presenca(p_sessao uuid, p_inventario uuid, p_sair boolean default false)
returns table (usuario_id uuid, nome text, inventario_id uuid, codigo_coleta text)
language plpgsql security definer set search_path = ''
as $presenca$
declare
  empresa uuid := grupo_bv.empresa_ativa();
  operador uuid := auth.uid();
  coleta uuid;
  agora timestamptz := clock_timestamp();
begin
  if empresa is null or operador is null or p_sessao is null or (
    not public.bv_admin_autorizado() and not exists (
      select 1 from public.usuario_permissoes p
      where p.usuario_id = operador and p.empresa_id = empresa
        and p.modulo_nome = 'Inventario' and p.permitido
    )
  ) then
    raise exception 'Sem acesso ao Inventário nesta empresa.' using errcode = '42501';
  end if;

  if p_sair then
    delete from grupo_bv.inventario_presencas p
    where p.empresa_id = empresa and p.usuario_id = operador and p.sessao_id = p_sessao;
    return;
  end if;

  if p_inventario is not null then
    select i.id into coleta from public.inventarios i
    where i.id = p_inventario and i.empresa_id = empresa
      and i.status is distinct from 'Finalizado'
    for share;
  end if;

  -- Remove o histórico de presença já expirado na empresa.
  delete from grupo_bv.inventario_presencas p
  where p.empresa_id = empresa and p.vista_em < agora - interval '10 minutes';

  insert into grupo_bv.inventario_presencas as p (empresa_id, usuario_id, sessao_id, inventario_id, vista_em)
  values (empresa, operador, p_sessao, coleta, agora)
  on conflict on constraint inventario_presencas_pkey do update
    set inventario_id = excluded.inventario_id, vista_em = excluded.vista_em;

  return query
    select distinct u.id, u.nome::text, i.id, i.codigo_customizado::text
    from grupo_bv.inventario_presencas p
    join public.usuarios u on u.id = p.usuario_id
    left join public.inventarios i on i.id = p.inventario_id and i.empresa_id = empresa
      and i.status is distinct from 'Finalizado'
    where p.empresa_id = empresa and p.vista_em > clock_timestamp() - interval '75 seconds'
    order by 2, 1, 4;
end;
$presenca$;

-- O mesmo bloqueio de linha que serializa as gravações também coordena a entrada
-- de operadores. A saída de outra aba não encerra a coleta inteira.
create function grupo_bv.inventario_proteger_coleta_online()
returns trigger
language plpgsql security definer set search_path = ''
as $proteger$
declare
  sessao text := current_setting('hazon.inventario_sessao', true);
begin
  if tg_op = 'UPDATE' then
    if new.status is distinct from 'Finalizado' or old.status is not distinct from new.status then
      return new;
    end if;
  end if;

  if exists (
    select 1 from grupo_bv.inventario_presencas p
    where p.empresa_id = old.empresa_id and p.inventario_id = old.id
      and p.vista_em > clock_timestamp() - interval '75 seconds'
      and (tg_op = 'DELETE' or p.usuario_id is distinct from auth.uid()
        or p.sessao_id::text is distinct from sessao)
  ) then
    raise exception 'Há outras sessões contando neste inventário. Aguarde que elas pausem a contagem.'
      using errcode = '55006';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$proteger$;

create trigger inventario_proteger_coleta_online
  before update of status or delete on public.inventarios
  for each row execute function grupo_bv.inventario_proteger_coleta_online();

create function public.inventario_sincronizar_contagem(
  p_inventario uuid, p_versao integer, p_acao text, p_itens jsonb,
  p_removidos uuid[], p_sessao uuid, p_edicao_finalizada boolean default false
)
returns void
language plpgsql security invoker set search_path = ''
as $sincronizar$
declare
  empresa uuid := grupo_bv.empresa_ativa();
  finalizada boolean;
begin
  if p_acao is null or p_acao not in ('auto', 'pausar', 'finalizar') or p_sessao is null then
    raise exception 'Ação de inventário inválida.' using errcode = '22023';
  end if;

  select i.status is not distinct from 'Finalizado' into finalizada
  from public.inventarios i where i.id = p_inventario and i.empresa_id = empresa for update;
  if not found then
    raise exception 'Coleta não encontrada nesta empresa.' using errcode = 'P0002';
  end if;
  if finalizada is distinct from p_edicao_finalizada or (finalizada and p_acao = 'auto') then
    raise exception 'Esta coleta foi finalizada. As alterações pendentes permanecem nesta aba.'
      using errcode = '55000';
  end if;

  perform set_config('hazon.inventario_sessao', p_sessao::text, true);
  perform public.inventario_gravar_contagem(p_inventario, p_versao,
    case p_acao when 'finalizar' then 'salvar' else 'pausar' end, p_itens, p_removidos);
end;
$sincronizar$;

revoke all on function grupo_bv.inventario_proteger_coleta_online() from public, anon, authenticated;
revoke all on function public.inventario_presenca(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.inventario_sincronizar_contagem(uuid, integer, text, jsonb, uuid[], uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.inventario_presenca(uuid, uuid, boolean),
  public.inventario_sincronizar_contagem(uuid, integer, text, jsonb, uuid[], uuid, boolean)
  to authenticated;

notify pgrst, 'reload schema';
commit;

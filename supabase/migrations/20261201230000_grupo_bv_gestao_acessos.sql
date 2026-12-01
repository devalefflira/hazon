begin;

-- Confirma a identidade antes de conceder o acesso integral.
do $$
declare
  principal constant uuid := 'e48a00d8-b17e-4c4d-b3c9-fdc8ba6f6242';
begin
  if not exists (
    select 1 from auth.users a join public.usuarios u on u.id = a.id
    where a.id = principal and lower(a.email) = 'aleff@hazon.com'
      and lower(u.email) = 'aleff@hazon.com'
      and u.perfil_id = '46a7c424-870f-4aa7-b90d-7ba29ed68cc0'
  ) then
    raise exception 'O UUID, e-mail e perfil do administrador Aleff precisam corresponder no Supabase.';
  end if;

  insert into grupo_bv.administradores (usuario_id) values (principal)
  on conflict do nothing;
  insert into public.usuario_empresas (empresa_id, usuario_id, habilitado)
  select id, principal, true from public.empresas
  on conflict (empresa_id, usuario_id) do update set habilitado = true;
end $$;

create or replace function public.bv_admin_autorizado() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from grupo_bv.administradores a
    where a.usuario_id = auth.uid()
      and a.usuario_id = 'e48a00d8-b17e-4c4d-b3c9-fdc8ba6f6242'::uuid
  )
$$;

create or replace function grupo_bv.habilitar_administrador_na_empresa() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.usuario_empresas (empresa_id, usuario_id)
  select new.id, a.usuario_id from grupo_bv.administradores a
  where a.usuario_id = 'e48a00d8-b17e-4c4d-b3c9-fdc8ba6f6242'::uuid
  on conflict (empresa_id, usuario_id) do nothing;
  return new;
end $$;
revoke all on function grupo_bv.habilitar_administrador_na_empresa() from public;
drop trigger if exists bv_acesso_administrador_empresa on public.empresas;
create trigger bv_acesso_administrador_empresa after insert on public.empresas
for each row execute function grupo_bv.habilitar_administrador_na_empresa();

-- A alteração de vínculos agora passa pela operação transacional de cadastro.
revoke execute on function public.bv_definir_empresas(uuid, uuid[], uuid)
  from public, anon, authenticated;

create or replace function public.bv_dados_gestao() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.bv_admin_autorizado() then
    raise exception 'Acesso administrativo obrigatório' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'empresas', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'nome_fantasia', nome_fantasia)
                       order by codigo)
      from public.empresas where ativa
    ), '[]'::jsonb),
    'perfis', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'nome', nome) order by nome::text)
      from public.perfis
    ), '[]'::jsonb),
    'usuarios', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', u.id, 'nome', u.nome, 'email', u.email, 'setor', u.setor,
        'perfil_id', u.perfil_id, 'perfil_nome', p.nome,
        'acesso_integral', u.id = auth.uid(),
        'empresas', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', ue.empresa_id, 'padrao', ue.padrao,
            'modulos', coalesce((
              select jsonb_agg(distinct up.modulo_nome)
              from public.usuario_permissoes up
              where up.usuario_id = u.id and up.empresa_id = ue.empresa_id and up.permitido
            ), '[]'::jsonb)
          ))
          from public.usuario_empresas ue join public.empresas e on e.id = ue.empresa_id
          where ue.usuario_id = u.id and ue.habilitado and e.ativa
        ), '[]'::jsonb)
      ) order by u.nome, u.id)
      from public.usuarios u left join public.perfis p on p.id = u.perfil_id
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.bv_salvar_usuario(
  p_usuario uuid, p_nome text, p_email text, p_setor text, p_perfil uuid,
  p_acessos jsonb, p_padrao uuid, p_criar boolean
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  empresas uuid[];
  perfil_atual uuid;
begin
  if not public.bv_admin_autorizado() then
    raise exception 'Acesso administrativo obrigatório' using errcode = '42501';
  end if;
  if not exists (select 1 from auth.users where id = p_usuario and lower(email) = lower(p_email)) then
    raise exception 'O e-mail precisa corresponder à conta no Supabase Auth';
  end if;
  if coalesce(btrim(p_nome), '') = '' or coalesce(btrim(p_setor), '') = '' or p_perfil is null then
    raise exception 'Preencha nome, setor e perfil';
  end if;

  select u.perfil_id into perfil_atual from public.usuarios u where u.id = p_usuario for update;
  if p_usuario = auth.uid() then
    if p_criar or p_acessos is not null or p_padrao is not null or perfil_atual is distinct from p_perfil then
      raise exception 'O perfil e o acesso integral do administrador principal são protegidos' using errcode = '42501';
    end if;
  elsif jsonb_typeof(p_acessos) is distinct from 'object' then
    raise exception 'Informe as empresas e os módulos habilitados';
  end if;

  if p_criar then
    insert into public.usuarios (id, nome, email, setor, perfil_id)
    values (p_usuario, btrim(p_nome), p_email, btrim(p_setor), p_perfil);
  else
    update public.usuarios set nome = btrim(p_nome), email = p_email,
      setor = btrim(p_setor), perfil_id = p_perfil, updated_at = now()
    where id = p_usuario;
    if not found then raise exception 'Cadastro do usuário não localizado'; end if;
  end if;

  if p_acessos is not null then
    select coalesce(array_agg(chave::uuid), '{}'::uuid[]) into empresas
    from jsonb_object_keys(p_acessos) as e(chave);
    perform public.bv_definir_empresas(p_usuario, empresas, p_padrao);

    delete from public.usuario_permissoes up where up.usuario_id = p_usuario
      and exists (select 1 from public.empresas e where e.id = up.empresa_id and e.ativa);
    insert into public.usuario_permissoes (usuario_id, empresa_id, modulo_nome, permitido)
    select distinct p_usuario, e.chave::uuid, m.nome, true
    from jsonb_each(p_acessos) e(chave, modulos)
    cross join lateral jsonb_array_elements_text(e.modulos) m(nome)
    where btrim(m.nome) <> '';
  end if;
end $$;

create or replace function public.bv_salvar_modulos(p_usuario uuid, p_modulos text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  empresa uuid := grupo_bv.empresa_ativa();
begin
  if not public.bv_admin_autorizado() or p_usuario = auth.uid() or empresa is null then
    raise exception 'Acesso administrativo e empresa ativa são obrigatórios' using errcode = '42501';
  end if;
  perform 1 from public.usuarios where id = p_usuario for update;
  if not exists (
    select 1 from public.usuario_empresas
    where usuario_id = p_usuario and empresa_id = empresa and habilitado
  ) then
    raise exception 'O usuário precisa estar habilitado na empresa ativa';
  end if;

  delete from public.usuario_permissoes where usuario_id = p_usuario and empresa_id = empresa;
  insert into public.usuario_permissoes (usuario_id, empresa_id, modulo_nome, permitido)
  select distinct p_usuario, empresa, m.nome, true
  from unnest(p_modulos) m(nome) where btrim(m.nome) <> '';
end $$;

create or replace function public.bv_excluir_usuario(p_usuario uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.bv_admin_autorizado() or p_usuario = auth.uid() then
    raise exception 'Exclusão não autorizada' using errcode = '42501';
  end if;
  perform 1 from public.usuarios where id = p_usuario for update;
  delete from public.usuario_permissoes where usuario_id = p_usuario;
  delete from public.usuarios where id = p_usuario;
end $$;

revoke all on function public.bv_dados_gestao(),
  public.bv_salvar_usuario(uuid,text,text,text,uuid,jsonb,uuid,boolean),
  public.bv_salvar_modulos(uuid,text[]), public.bv_excluir_usuario(uuid) from public, anon;
grant execute on function public.bv_dados_gestao(),
  public.bv_salvar_usuario(uuid,text,text,text,uuid,jsonb,uuid,boolean),
  public.bv_salvar_modulos(uuid,text[]), public.bv_excluir_usuario(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;

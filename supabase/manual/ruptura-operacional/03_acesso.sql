begin;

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

commit;

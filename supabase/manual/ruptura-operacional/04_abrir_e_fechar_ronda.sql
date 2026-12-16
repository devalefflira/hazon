begin;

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
revoke all on function public.osa_abrir_ronda(uuid) from public, anon;
grant execute on function public.osa_abrir_ronda(uuid) to authenticated;
revoke all on function public.osa_fechar_ronda(uuid) from public, anon;
grant execute on function public.osa_fechar_ronda(uuid) to authenticated;

commit;

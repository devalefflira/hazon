begin;

alter table public.inventario_itens
  add column if not exists ordem_captura bigint;

create sequence if not exists public.inventario_itens_ordem_captura_seq
  owned by public.inventario_itens.ordem_captura;

alter table public.inventario_itens
  alter column ordem_captura set default nextval('public.inventario_itens_ordem_captura_seq'::regclass);

create index if not exists inventario_itens_ordem_captura_idx
  on public.inventario_itens (inventario_id, ordem_captura asc nulls first, id);

notify pgrst, 'reload schema';

commit;

-- Keep one shop_orders payment header and persist every device as a line item.
create table if not exists public.shop_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.shop_orders(id) on delete cascade,
  product_id uuid not null references public.shop_products(id) on delete restrict,
  product_title text not null,
  quantity integer not null check (quantity between 1 and 10),
  unit_price_kes integer not null check (unit_price_kes > 0),
  line_total_kes integer not null check (line_total_kes = quantity * unit_price_kes),
  created_at timestamptz not null default now(),
  unique (order_id, product_id)
);

create index if not exists shop_order_items_order_id_idx on public.shop_order_items(order_id);
create index if not exists shop_order_items_product_id_idx on public.shop_order_items(product_id);

alter table public.shop_order_items enable row level security;

drop policy if exists "Customers and admins can read shop order items" on public.shop_order_items;
create policy "Customers and admins can read shop order items"
  on public.shop_order_items for select to authenticated
  using (
    exists (
      select 1 from public.shop_orders o
      where o.id = shop_order_items.order_id and o.user_id = (select auth.uid())
    ) or (select private.is_admin())
  );

 grant select on public.shop_order_items to authenticated;

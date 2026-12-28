begin;

update public.payment_provider_settings set enabled = false, updated_at = now() where provider = 'paystack';
update public.payment_provider_settings set enabled = true, updated_at = now() where provider = 'mpesa';
alter table public.host_meeting_payment_intents alter column provider set default 'mpesa';
alter table public.service_quote_payment_attempts alter column provider set default 'mpesa';

update public.host_meeting_payment_intents
set status = 'failed', gateway_response = 'No M-Pesa checkout request was created. Start a new M-Pesa attempt.'
where status = 'pending' and provider = 'mpesa' and checkout_request_id is null and amount_kes is null;
update public.host_meeting_payment_intents
set status = 'failed', gateway_response = 'Legacy payment provider is disabled. Start a new M-Pesa attempt.'
where status = 'pending' and provider = 'paystack' and checkout_request_id is null
  and checkout_url is null and coalesce(amount_minor, 0) = 0;

update public.movie_shop_products set is_test_only = false
where is_published = true and rights_confirmed = true;
alter table public.movie_shop_orders alter column test_mode set default false;
alter table public.movie_shop_payment_attempts alter column provider set default 'mpesa';
alter table public.movie_shop_payment_attempts drop constraint if exists movie_shop_payment_attempts_provider_check;
alter table public.movie_shop_payment_attempts
  add constraint movie_shop_payment_attempts_provider_check check (provider in ('mpesa', 'paystack'));
alter table public.movie_shop_payment_attempts
  add column if not exists checkout_request_id text,
  add column if not exists merchant_request_id text,
  add column if not exists phone_last4 text;
create unique index if not exists movie_shop_payment_attempts_checkout_request_id_idx
  on public.movie_shop_payment_attempts (checkout_request_id) where checkout_request_id is not null;

drop policy if exists "Public read published movie shop products" on public.movie_shop_products;
create policy "Public read published movie shop products"
  on public.movie_shop_products for select to anon, authenticated
  using (is_published = true and rights_confirmed = true and is_test_only = false);

create table if not exists public.shop_orders (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.shop_products(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  product_title text not null,
  quantity integer not null default 1 check (quantity between 1 and 10),
  unit_price_kes integer not null check (unit_price_kes > 0),
  amount_kes integer not null check (amount_kes > 0),
  delivery_fee_kes integer not null default 0 check (delivery_fee_kes >= 0),
  customer_name text not null,
  customer_email text not null,
  customer_phone text not null check (customer_phone ~ '^\\+[1-9][0-9]{7,14}$'),
  delivery_location text,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'review_required', 'cancelled')),
  fulfillment_status text not null default 'pending_stock_confirmation'
    check (fulfillment_status in ('pending_stock_confirmation', 'awaiting_delivery', 'sent', 'cancelled')),
  payment_reference text not null unique,
  test_mode boolean not null default false,
  paid_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists shop_orders_user_created_idx on public.shop_orders(user_id, created_at desc);
create index if not exists shop_orders_status_created_idx on public.shop_orders(status, created_at desc);

create table if not exists public.shop_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.shop_orders(id) on delete cascade,
  provider text not null default 'mpesa' check (provider = 'mpesa'),
  reference text not null unique,
  amount_kes integer not null check (amount_kes > 0),
  currency text not null default 'KES' check (currency = 'KES'),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'review_required')),
  checkout_request_id text,
  merchant_request_id text,
  phone_last4 text,
  receipt_number text,
  gateway_response text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create unique index if not exists shop_payment_attempts_checkout_request_id_idx
  on public.shop_payment_attempts(checkout_request_id) where checkout_request_id is not null;
create index if not exists shop_payment_attempts_order_created_idx on public.shop_payment_attempts(order_id, created_at desc);

alter table public.shop_orders enable row level security;
alter table public.shop_payment_attempts enable row level security;
drop policy if exists "Customers and admins can read shop orders" on public.shop_orders;
create policy "Customers and admins can read shop orders"
  on public.shop_orders for select to authenticated using (user_id = auth.uid() or private.is_admin());
drop policy if exists "Admins can read shop payment attempts" on public.shop_payment_attempts;
create policy "Admins can read shop payment attempts"
  on public.shop_payment_attempts for select to authenticated using (private.is_admin());
grant select on public.shop_orders, public.shop_payment_attempts to authenticated;

create or replace function public.admin_set_shop_order_fulfilment(p_order_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_order public.shop_orders;
begin
  if v_actor is null or not private.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_status not in ('awaiting_delivery', 'sent') then
    raise exception 'Invalid fulfilment status' using errcode = '22023';
  end if;
  select * into v_order from public.shop_orders where id = p_order_id for update;
  if not found then raise exception 'Shop order not found' using errcode = 'P0002'; end if;
  if v_order.status <> 'paid' then
    raise exception 'Only paid shop orders can be fulfilled' using errcode = '23514';
  end if;
  if p_status = 'awaiting_delivery' and v_order.fulfillment_status <> 'pending_stock_confirmation' then
    raise exception 'Stock can only be confirmed for an order awaiting stock confirmation' using errcode = '23514';
  end if;
  if p_status = 'sent' and v_order.fulfillment_status <> 'awaiting_delivery' then
    raise exception 'Only orders awaiting delivery can be marked sent' using errcode = '23514';
  end if;
  update public.shop_orders
  set fulfillment_status = p_status,
      delivered_at = case when p_status = 'sent' then now() else delivered_at end,
      updated_at = now()
  where id = p_order_id returning * into v_order;
  insert into public.audit_log(actor_id, action, entity, entity_id, meta)
  values (v_actor, 'SHOP_ORDER_FULFILMENT_UPDATED', 'shop_orders', p_order_id::text,
    jsonb_build_object('fulfillment_status', p_status));
  return jsonb_build_object('ok', true, 'order_id', v_order.id,
    'fulfillment_status', v_order.fulfillment_status, 'delivered_at', v_order.delivered_at);
end;
$$;
grant execute on function public.admin_set_shop_order_fulfilment(uuid, text) to authenticated;

commit;

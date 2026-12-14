-- Track Movie Shop email delivery from the original request submission timestamp.
-- Real purchases remain gated by confirmed rights and Paystack Live Mode.

alter table public.movie_shop_orders
  add column if not exists fulfillment_status text not null default 'blocked_pending_rights',
  add column if not exists delivered_at timestamptz,
  add column if not exists delivery_due_at timestamptz;

create or replace function private.set_movie_shop_delivery_deadline()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.delivery_due_at := new.created_at + interval '24 hours';
  return new;
end;
$$;

drop trigger if exists movie_shop_orders_set_delivery_deadline on public.movie_shop_orders;
create trigger movie_shop_orders_set_delivery_deadline
before insert or update of created_at on public.movie_shop_orders
for each row execute function private.set_movie_shop_delivery_deadline();

update public.movie_shop_orders
set delivery_due_at = created_at + interval '24 hours'
where delivery_due_at is null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'movie_shop_orders_fulfillment_status_check'
      and conrelid = 'public.movie_shop_orders'::regclass
  ) then
    alter table public.movie_shop_orders
      add constraint movie_shop_orders_fulfillment_status_check
      check (fulfillment_status in ('blocked_pending_rights', 'awaiting_delivery', 'sent', 'cancelled'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'movie_shop_orders_sent_requires_delivery_timestamp'
      and conrelid = 'public.movie_shop_orders'::regclass
  ) then
    alter table public.movie_shop_orders
      add constraint movie_shop_orders_sent_requires_delivery_timestamp
      check (fulfillment_status <> 'sent' or delivered_at is not null);
  end if;
end $$;

create index if not exists movie_shop_orders_fulfilment_idx
  on public.movie_shop_orders (fulfillment_status, created_at desc);

drop policy if exists "Admins update movie shop fulfilment" on public.movie_shop_orders;
create policy "Admins update movie shop fulfilment"
  on public.movie_shop_orders for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

comment on column public.movie_shop_orders.delivery_due_at is
  'Deadline exactly 24 hours after created_at; display in Africa/Nairobi time.';
comment on column public.movie_shop_orders.fulfillment_status is
  'Admin-managed email fulfilment state. Real delivery is gated until distribution rights are confirmed.';

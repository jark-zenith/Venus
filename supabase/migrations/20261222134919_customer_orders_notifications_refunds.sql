-- Customer commerce layer for the Venus storefront and workspace.
--
--   * customer_orders groups the services a signed-in customer submits from
--     the storefront basket. Each item becomes a normal quote_requests row, so
--     the existing review -> quotation -> 40/40/20 Paystack flow is reused
--     unchanged. Package prices are snapshotted as indicative prices only:
--     nothing is payable until Venus approves a quotation.
--   * user_notifications: in-app notifications for customers and freelancers,
--     written only by database triggers and RPCs (best effort, never blocking
--     payment processing).
--   * payment_refunds: refunds recorded by finance managers after they are
--     processed in the Paystack dashboard. Existing payment states are not
--     changed; refunds are shown alongside the verified payment.
--   * workspace_settings: owner-managed storefront switches.
--   * private.audit_row_change(): old/new audit records with an optional reason.
--
-- Not applied to production. Apply only with explicit approval.

------------------------------------------------------------------------------
-- Generic audit trigger (old and new values, optional reason).
------------------------------------------------------------------------------
create or replace function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_reason text := nullif(current_setting('venus.audit_reason', true), '');
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := to_jsonb(old) - 'token_hash';
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := to_jsonb(new) - 'token_hash';
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, meta)
  values (
    (select auth.uid()),
    tg_op,
    tg_table_name,
    coalesce(v_new ->> 'id', v_old ->> 'id', v_new ->> 'user_id', v_old ->> 'user_id'),
    jsonb_build_object('old', v_old, 'new', v_new)
      || case when v_reason is null then '{}'::jsonb else jsonb_build_object('reason', v_reason) end
  );
  return coalesce(new, old);
end;
$$;

revoke all on function private.audit_row_change() from public, anon, authenticated;

drop trigger if exists service_catalog_audit on public.service_catalog;
create trigger service_catalog_audit
after insert or update or delete on public.service_catalog
for each row execute function private.audit_row_change();

drop trigger if exists service_quotes_audit on public.service_quotes;
create trigger service_quotes_audit
after insert or update or delete on public.service_quotes
for each row execute function private.audit_row_change();

drop trigger if exists movie_shop_products_audit on public.movie_shop_products;
create trigger movie_shop_products_audit
after insert or update or delete on public.movie_shop_products
for each row execute function private.audit_row_change();

------------------------------------------------------------------------------
-- Workspace settings (single row, owner-managed, publicly readable).
------------------------------------------------------------------------------
create table if not exists public.workspace_settings (
  id boolean primary key default true check (id),
  accept_service_orders boolean not null default true,
  order_notice text check (order_notice is null or char_length(order_notice) <= 500),
  support_email text check (
    support_email is null
    or (char_length(support_email) <= 254 and support_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')
  ),
  support_phone text check (support_phone is null or support_phone ~ '^\+?[0-9 ]{9,18}$'),
  updated_at timestamptz not null default now()
);

insert into public.workspace_settings (id) values (true) on conflict (id) do nothing;

alter table public.workspace_settings enable row level security;
revoke all on public.workspace_settings from public, anon, authenticated;
grant select on public.workspace_settings to anon, authenticated;
grant update (accept_service_orders, order_notice, support_email, support_phone) on public.workspace_settings to authenticated;

drop policy if exists "Anyone reads workspace settings" on public.workspace_settings;
create policy "Anyone reads workspace settings"
  on public.workspace_settings for select to anon, authenticated
  using (true);
drop policy if exists "Owners update workspace settings" on public.workspace_settings;
create policy "Owners update workspace settings"
  on public.workspace_settings for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop trigger if exists workspace_settings_touch on public.workspace_settings;
create trigger workspace_settings_touch
before update on public.workspace_settings
for each row execute function private.touch_updated_at();

drop trigger if exists workspace_settings_audit on public.workspace_settings;
create trigger workspace_settings_audit
after update on public.workspace_settings
for each row execute function private.audit_row_change();

------------------------------------------------------------------------------
-- Customer orders.
------------------------------------------------------------------------------
create table if not exists public.customer_orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique check (order_number ~ '^VW-[0-9]{6}-[0-9A-F]{6}$'),
  user_id uuid not null references auth.users(id) on delete restrict,
  contact_name text not null check (char_length(btrim(contact_name)) between 2 and 120),
  contact_email text not null check (
    char_length(contact_email) <= 254 and contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  ),
  contact_phone text check (contact_phone is null or contact_phone ~ '^\+?[0-9 ]{9,18}$'),
  company text check (company is null or char_length(company) <= 120),
  notes text check (notes is null or char_length(notes) <= 2000),
  item_count smallint not null check (item_count between 1 and 10),
  indicative_total_kes bigint not null default 0 check (indicative_total_kes >= 0),
  status text not null default 'submitted' check (status in ('submitted', 'cancelled')),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'cancelled') = (cancelled_at is not null))
);

create index if not exists customer_orders_user_idx on public.customer_orders (user_id, created_at desc);
create index if not exists customer_orders_created_idx on public.customer_orders (created_at desc);

alter table public.customer_orders enable row level security;
revoke all on public.customer_orders from public, anon, authenticated;
grant select on public.customer_orders to authenticated;

drop policy if exists "Customers read own orders" on public.customer_orders;
create policy "Customers read own orders"
  on public.customer_orders for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "Operations staff read customer orders" on public.customer_orders;
create policy "Operations staff read customer orders"
  on public.customer_orders for select to authenticated
  using (
    (select private.has_permission('operations.manage'))
    or (select private.has_permission('finance.view'))
  );
-- Orders are created and cancelled only through the RPCs below.

drop trigger if exists customer_orders_touch on public.customer_orders;
create trigger customer_orders_touch
before update on public.customer_orders
for each row execute function private.touch_updated_at();

drop trigger if exists customer_orders_audit on public.customer_orders;
create trigger customer_orders_audit
after update on public.customer_orders
for each row execute function private.audit_row_change();

-- Order item snapshot on the existing service request rows. These columns are
-- not part of the public insert grant, so only submit_service_order() sets them.
alter table public.quote_requests
  add column if not exists order_id uuid references public.customer_orders(id) on delete set null,
  add column if not exists package_name text check (package_name is null or char_length(package_name) between 1 and 40),
  add column if not exists package_price_kes integer check (package_price_kes is null or package_price_kes >= 0),
  add column if not exists billing_period text check (billing_period is null or billing_period in ('one_time', 'monthly'));

create index if not exists quote_requests_order_idx on public.quote_requests (order_id) where order_id is not null;

-- Basket orders are rate limited per account inside submit_service_order();
-- the per-email limit keeps protecting the public quote form.
create or replace function private.throttle_quote_requests()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.order_id is null and (
    select count(*) from public.quote_requests
    where order_id is null
      and lower(email) = lower(new.email)
      and created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception 'Too many requests for this email. Please try again later.';
  end if;
  if (select count(*) from public.quote_requests where created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Venus is receiving a lot of requests. Please try again shortly.';
  end if;
  return new;
end;
$$;

------------------------------------------------------------------------------
-- In-app notifications.
------------------------------------------------------------------------------
create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('order', 'request', 'quotation', 'payment', 'refund', 'project', 'task', 'movie')),
  title text not null check (char_length(title) between 1 and 160),
  body text not null check (char_length(body) between 1 and 600),
  link_path text check (link_path is null or (link_path like '/%' and char_length(link_path) <= 300)),
  entity_id uuid,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists user_notifications_user_idx on public.user_notifications (user_id, created_at desc);
create index if not exists user_notifications_unread_idx on public.user_notifications (user_id) where read_at is null;

alter table public.user_notifications enable row level security;
revoke all on public.user_notifications from public, anon, authenticated;
grant select on public.user_notifications to authenticated;
grant update (read_at) on public.user_notifications to authenticated;

drop policy if exists "Users read own notifications" on public.user_notifications;
create policy "Users read own notifications"
  on public.user_notifications for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "Users mark own notifications read" on public.user_notifications;
create policy "Users mark own notifications read"
  on public.user_notifications for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Best-effort insert: a notification problem must never roll back the change
-- that caused it (for example a verified payment being recorded).
create or replace function private.notify_user(
  p_user_id uuid,
  p_category text,
  p_title text,
  p_body text,
  p_link_path text default null,
  p_entity_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    return;
  end if;
  insert into public.user_notifications (user_id, category, title, body, link_path, entity_id)
  values (p_user_id, p_category, left(p_title, 160), left(p_body, 600), p_link_path, p_entity_id);
exception when others then
  raise warning 'Venus notification skipped: %', sqlerrm;
end;
$$;

revoke all on function private.notify_user(uuid, text, text, text, text, uuid) from public, anon, authenticated;

create or replace function private.service_label(p_service_key text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.title from public.service_catalog s where s.service_key = p_service_key),
    initcap(replace(coalesce(p_service_key, 'service'), '-', ' '))
  )
$$;

revoke all on function private.service_label(text) from public, anon, authenticated;

create or replace function private.format_kes(p_amount bigint)
returns text
language sql
immutable
set search_path = ''
as $$
  select 'KES ' || to_char(coalesce(p_amount, 0), 'FM999,999,999,990')
$$;

revoke all on function private.format_kes(bigint) from public, anon, authenticated;

-- Request status changes -> customer notification.
create or replace function private.notify_customer_request_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_label text;
begin
  if new.user_id is null or new.status is not distinct from old.status then
    return new;
  end if;
  if coalesce(current_setting('venus.suppress_request_notifications', true), '') = 'on' then
    return new;
  end if;
  v_label := private.service_label(new.service);
  if new.status = 'contacted' then
    perform private.notify_user(new.user_id, 'request', 'We are reviewing your request',
      'Venus has started reviewing your ' || v_label || ' request.', '/workspace/requests', new.id);
  elsif new.status = 'quoted' then
    perform private.notify_user(new.user_id, 'request', 'Quotation in preparation',
      'Venus is preparing a quotation for your ' || v_label || ' request.', '/workspace/requests', new.id);
  elsif new.status = 'won' then
    perform private.notify_user(new.user_id, 'request', 'Request approved',
      'Your ' || v_label || ' request has been approved. Your payment schedule will appear under Quotations.', '/workspace/quotations', new.id);
  elsif new.status = 'lost' then
    perform private.notify_user(new.user_id, 'request', 'Request closed',
      'Your ' || v_label || ' request has been closed. Contact Venus support if you have questions.', '/workspace/requests', new.id);
  end if;
  return new;
end;
$$;

revoke all on function private.notify_customer_request_status() from public, anon, authenticated;

drop trigger if exists quote_requests_notify_customer on public.quote_requests;
create trigger quote_requests_notify_customer
after update of status on public.quote_requests
for each row execute function private.notify_customer_request_status();

-- New quotation -> customer notification.
create or replace function private.notify_customer_quotation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.quote_requests%rowtype;
begin
  select * into v_request from public.quote_requests where id = new.quote_request_id;
  if v_request.user_id is not null then
    perform private.notify_user(v_request.user_id, 'quotation', 'Your quotation is ready',
      'Your ' || private.service_label(v_request.service) || ' quotation totals ' || private.format_kes(new.total_kes)
        || '. The 40% deposit is now due.', '/workspace/quotations', new.id);
  end if;
  return new;
exception when others then
  raise warning 'Venus quotation notification skipped: %', sqlerrm;
  return new;
end;
$$;

revoke all on function private.notify_customer_quotation() from public, anon, authenticated;

drop trigger if exists service_quotes_notify_customer on public.service_quotes;
create trigger service_quotes_notify_customer
after insert on public.service_quotes
for each row execute function private.notify_customer_quotation();

-- Milestone status changes -> customer notification.
create or replace function private.notify_customer_installment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_service text;
  v_stage text;
begin
  if new.status is not distinct from old.status then
    return new;
  end if;
  select qr.user_id, qr.service into v_user, v_service
  from public.service_quotes sq
  join public.quote_requests qr on qr.id = sq.quote_request_id
  where sq.id = new.service_quote_id;
  if v_user is null then
    return new;
  end if;
  v_stage := initcap(new.stage) || ' (' || trim(to_char(new.percentage, 'FM990')) || '%)';
  if new.status = 'due' and old.status = 'locked' then
    perform private.notify_user(v_user, 'payment', 'Payment milestone due',
      v_stage || ' payment of ' || private.format_kes(new.amount_kes) || ' for ' || private.service_label(v_service) || ' is now due.',
      '/workspace/quotations', new.id);
  elsif new.status = 'paid' then
    perform private.notify_user(v_user, 'payment', 'Payment received',
      'We received your ' || lower(v_stage) || ' payment of ' || private.format_kes(new.amount_kes) || ' for ' || private.service_label(v_service) || '.',
      '/workspace/payments', new.id);
  elsif new.status = 'failed' then
    perform private.notify_user(v_user, 'payment', 'Payment not completed',
      'Your ' || lower(v_stage) || ' payment for ' || private.service_label(v_service) || ' was not completed. You can try again from your workspace.',
      '/workspace/quotations', new.id);
  elsif new.status = 'review_required' then
    perform private.notify_user(v_user, 'payment', 'Payment under review',
      'Your ' || lower(v_stage) || ' payment for ' || private.service_label(v_service) || ' needs a manual check by Venus. We will update you shortly.',
      '/workspace/payments', new.id);
  end if;
  return new;
exception when others then
  raise warning 'Venus installment notification skipped: %', sqlerrm;
  return new;
end;
$$;

revoke all on function private.notify_customer_installment() from public, anon, authenticated;

drop trigger if exists service_quote_installments_notify_customer on public.service_quote_installments;
create trigger service_quote_installments_notify_customer
after update of status on public.service_quote_installments
for each row execute function private.notify_customer_installment();

-- Movie Shop payment and delivery -> customer notification (live orders only).
create or replace function private.notify_customer_movie_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.test_mode then
    return new;
  end if;
  if new.status = 'paid' and old.status is distinct from 'paid' then
    perform private.notify_user(new.user_id, 'movie', 'Movie Shop payment received',
      'Payment for ' || new.product_title || ' was verified. Delivery is tracked in your workspace.', '/workspace/orders', new.id);
  end if;
  if new.fulfillment_status = 'sent' and old.fulfillment_status is distinct from 'sent' then
    perform private.notify_user(new.user_id, 'movie', 'Movie Shop delivery sent',
      new.product_title || ' was sent to ' || new.customer_email || '.', '/workspace/orders', new.id);
  end if;
  return new;
exception when others then
  raise warning 'Venus movie notification skipped: %', sqlerrm;
  return new;
end;
$$;

revoke all on function private.notify_customer_movie_order() from public, anon, authenticated;

drop trigger if exists movie_shop_orders_notify_customer on public.movie_shop_orders;
create trigger movie_shop_orders_notify_customer
after update of status, fulfillment_status on public.movie_shop_orders
for each row execute function private.notify_customer_movie_order();

------------------------------------------------------------------------------
-- Submit a basket order (signed-in customers only).
------------------------------------------------------------------------------
create or replace function public.submit_service_order(p_items jsonb, p_contact jsonb, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_accepting boolean;
  v_name text := btrim(coalesce(p_contact ->> 'name', ''));
  v_email text := lower(btrim(coalesce(p_contact ->> 'email', '')));
  v_phone text := nullif(btrim(coalesce(p_contact ->> 'phone', '')), '');
  v_company text := nullif(btrim(coalesce(p_contact ->> 'company', '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_count integer;
  v_order_id uuid;
  v_order_number text;
  v_attempt integer;
  v_item jsonb;
  v_service public.service_catalog%rowtype;
  v_package jsonb;
  v_package_name text;
  v_price integer;
  v_requirements text;
  v_timeline text;
  v_details text;
  v_total bigint := 0;
  v_request_id uuid;
  v_items_out jsonb := '[]'::jsonb;
begin
  if v_user is null then
    raise exception 'Sign in to submit a service order.' using errcode = '42501';
  end if;
  if not private.is_active() then
    raise exception 'This account is suspended. Contact Venus support.' using errcode = '42501';
  end if;

  select ws.accept_service_orders into v_accepting from public.workspace_settings ws where ws.id;
  if v_accepting is false then
    raise exception 'Venus is not accepting new service orders right now. Please try again later.' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.customer_orders o
    where o.user_id = v_user and o.created_at > now() - interval '1 minute'
  ) then
    raise exception 'Please wait a minute before submitting another order.' using errcode = 'P0001';
  end if;
  if (
    select count(*) from public.customer_orders o
    where o.user_id = v_user and o.created_at > now() - interval '24 hours'
  ) >= 5 then
    raise exception 'You have reached the daily order limit. Contact Venus support if you need more help.' using errcode = 'P0001';
  end if;

  if char_length(v_name) not between 2 and 120 then
    raise exception 'Enter your full name (2 to 120 characters).' using errcode = '22023';
  end if;
  if char_length(v_email) > 254 or v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address.' using errcode = '22023';
  end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9 ]{9,18}$' then
    raise exception 'Enter a valid phone number, for example +254 712 345 678.' using errcode = '22023';
  end if;
  if v_company is not null and char_length(v_company) > 120 then
    raise exception 'Keep the company name under 120 characters.' using errcode = '22023';
  end if;
  if v_notes is not null and char_length(v_notes) > 2000 then
    raise exception 'Keep the order notes under 2,000 characters.' using errcode = '22023';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one service to your order.' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_items);
  if v_count > 10 then
    raise exception 'An order can include up to 10 services.' using errcode = '22023';
  end if;

  for v_attempt in 1..5 loop
    v_order_number := 'VW-' || to_char(now() at time zone 'Africa/Nairobi', 'YYMMDD') || '-'
      || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    begin
      insert into public.customer_orders
        (order_number, user_id, contact_name, contact_email, contact_phone, company, notes, item_count)
      values
        (v_order_number, v_user, v_name, v_email, v_phone, v_company, v_notes, v_count)
      returning id into v_order_id;
      exit;
    exception when unique_violation then
      if v_attempt = 5 then
        raise;
      end if;
    end;
  end loop;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'One of the order items is invalid. Refresh your basket and try again.' using errcode = '22023';
    end if;

    select * into v_service
    from public.service_catalog s
    where s.service_key = (v_item ->> 'service_key') and s.is_active;
    if not found then
      raise exception 'One of the selected services is no longer available. Refresh your basket and try again.' using errcode = '22023';
    end if;

    v_package_name := nullif(btrim(coalesce(v_item ->> 'package', '')), '');
    v_package := null;
    v_price := null;
    if jsonb_array_length(v_service.packages) > 0 then
      select pkg into v_package
      from jsonb_array_elements(v_service.packages) as pkg
      where pkg ->> 'name' = v_package_name
      limit 1;
      if v_package is null then
        raise exception 'Choose one of the listed packages for %.', v_service.title using errcode = '22023';
      end if;
      v_price := round((v_package ->> 'price_kes')::numeric)::integer;
    else
      v_package_name := null;
    end if;

    v_requirements := btrim(coalesce(v_item ->> 'requirements', ''));
    if char_length(v_requirements) < 20 then
      raise exception 'Describe what you need for % in at least 20 characters.', v_service.title using errcode = '22023';
    end if;
    if char_length(v_requirements) > 3500 then
      raise exception 'Keep the requirements for % under 3,500 characters.', v_service.title using errcode = '22023';
    end if;

    v_timeline := nullif(v_item ->> 'timeline', '');
    if v_timeline is not null and v_timeline not in ('asap', '1-month', '1-3-months', 'flexible') then
      raise exception 'Choose a valid timeline for %.', v_service.title using errcode = '22023';
    end if;

    v_details := 'Order ' || v_order_number
      || case
           when v_package_name is null then ''
           else ' | Package: ' || v_package_name || ' (indicative ' || private.format_kes(v_price)
                || case when v_service.billing_period = 'monthly' then ' per month' else '' end || ')'
         end
      || E'\n\n' || v_requirements;

    insert into public.quote_requests
      (user_id, name, email, phone, company, service, timeline, details,
       order_id, package_name, package_price_kes, billing_period)
    values
      (v_user, v_name, v_email, v_phone, v_company, v_service.service_key, v_timeline, v_details,
       v_order_id, v_package_name, v_price, v_service.billing_period)
    returning id into v_request_id;

    v_total := v_total + coalesce(v_price, 0);
    v_items_out := v_items_out || jsonb_build_array(jsonb_build_object(
      'request_id', v_request_id,
      'service_key', v_service.service_key,
      'service_title', v_service.title,
      'package', v_package_name,
      'package_price_kes', v_price,
      'billing_period', v_service.billing_period
    ));
  end loop;

  update public.customer_orders set indicative_total_kes = v_total where id = v_order_id;

  perform private.notify_user(v_user, 'order', 'Order received',
    'Venus received order ' || v_order_number || ' with ' || v_count
      || case when v_count = 1 then ' service' else ' services' end
      || '. We will review your requirements and send an approved quotation before any payment is due.',
    '/workspace/orders', v_order_id);

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'item_count', v_count,
    'indicative_total_kes', v_total,
    'items', v_items_out
  );
end;
$$;

revoke all on function public.submit_service_order(jsonb, jsonb, text) from public, anon;
grant execute on function public.submit_service_order(jsonb, jsonb, text) to authenticated;

-- Customers may cancel an order only before Venus has started reviewing it.
create or replace function public.cancel_my_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_order public.customer_orders%rowtype;
begin
  if v_user is null then
    raise exception 'Sign in to manage your orders.' using errcode = '42501';
  end if;
  select * into v_order from public.customer_orders o
  where o.id = p_order_id and o.user_id = v_user
  for update;
  if not found then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;
  if v_order.status = 'cancelled' then
    raise exception 'This order is already cancelled.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.quote_requests qr
    where qr.order_id = p_order_id and qr.status <> 'new'
  ) then
    raise exception 'Venus has already started reviewing this order. Contact support to change it.' using errcode = '22023';
  end if;

  perform set_config('venus.suppress_request_notifications', 'on', true);
  update public.quote_requests
     set status = 'lost',
         admin_notes = left(coalesce(admin_notes || E'\n', '') || 'Cancelled by the customer before review.', 2000)
   where order_id = p_order_id;
  perform set_config('venus.suppress_request_notifications', 'off', true);

  update public.customer_orders
     set status = 'cancelled', cancelled_at = now()
   where id = p_order_id;

  perform private.notify_user(v_user, 'order', 'Order cancelled',
    'Order ' || v_order.order_number || ' was cancelled before review. Nothing was charged.',
    '/workspace/orders', p_order_id);

  return jsonb_build_object('order_id', p_order_id, 'status', 'cancelled');
end;
$$;

revoke all on function public.cancel_my_order(uuid) from public, anon;
grant execute on function public.cancel_my_order(uuid) to authenticated;

------------------------------------------------------------------------------
-- Refunds (recorded by finance managers after processing them in Paystack).
------------------------------------------------------------------------------
create table if not exists public.payment_refunds (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('service_quote', 'movie_shop')),
  payment_reference text not null check (char_length(payment_reference) <= 120),
  installment_id uuid references public.service_quote_installments(id) on delete restrict,
  movie_order_id uuid references public.movie_shop_orders(id) on delete restrict,
  amount_kes integer not null check (amount_kes >= 1),
  reason text not null check (char_length(btrim(reason)) between 5 and 500),
  provider_reference text check (provider_reference is null or char_length(provider_reference) <= 120),
  refunded_at timestamptz not null default now(),
  recorded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint payment_refunds_source_target check (
    (source = 'service_quote' and installment_id is not null and movie_order_id is null)
    or (source = 'movie_shop' and movie_order_id is not null and installment_id is null)
  )
);

create index if not exists payment_refunds_reference_idx on public.payment_refunds (payment_reference);
create index if not exists payment_refunds_refunded_idx on public.payment_refunds (refunded_at desc);

alter table public.payment_refunds enable row level security;
revoke all on public.payment_refunds from public, anon, authenticated;
grant select on public.payment_refunds to authenticated;

drop policy if exists "Finance staff read refunds" on public.payment_refunds;
create policy "Finance staff read refunds"
  on public.payment_refunds for select to authenticated
  using ((select private.has_permission('finance.view')));

drop trigger if exists payment_refunds_audit on public.payment_refunds;
create trigger payment_refunds_audit
after insert or update or delete on public.payment_refunds
for each row execute function private.audit_row_change();

create or replace function public.record_payment_refund(
  p_reference text,
  p_amount_kes integer,
  p_reason text,
  p_provider_reference text default null,
  p_refunded_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_reference text := btrim(coalesce(p_reference, ''));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_source text;
  v_installment_id uuid;
  v_movie_order_id uuid;
  v_customer uuid;
  v_paid integer;
  v_already bigint;
  v_label text;
  v_status text;
  v_test_mode boolean;
  v_refund_id uuid;
begin
  if not private.has_permission('finance.manage') then
    raise exception 'Only finance managers can record refunds.' using errcode = '42501';
  end if;
  if p_amount_kes is null or p_amount_kes < 1 then
    raise exception 'Enter the refunded amount in KES.' using errcode = '22023';
  end if;
  if char_length(v_reason) not between 5 and 500 then
    raise exception 'Give a short reason for the refund (5 to 500 characters).' using errcode = '22023';
  end if;
  if p_provider_reference is not null and char_length(p_provider_reference) > 120 then
    raise exception 'The Paystack refund reference is too long.' using errcode = '22023';
  end if;
  if p_refunded_at is not null and p_refunded_at > now() + interval '5 minutes' then
    raise exception 'The refund date cannot be in the future.' using errcode = '22023';
  end if;

  -- Serialize refunds for the same payment reference.
  perform pg_advisory_xact_lock(hashtext('venus_refund:' || v_reference));

  select a.installment_id, a.amount_kes, a.status, qr.user_id, private.service_label(qr.service)
    into v_installment_id, v_paid, v_status, v_customer, v_label
  from public.service_quote_payment_attempts a
  join public.service_quote_installments i on i.id = a.installment_id
  join public.service_quotes sq on sq.id = i.service_quote_id
  join public.quote_requests qr on qr.id = sq.quote_request_id
  where a.reference = v_reference;

  if found then
    v_source := 'service_quote';
  else
    select o.id, o.amount_kes, o.status, o.user_id, o.product_title, o.test_mode
      into v_movie_order_id, v_paid, v_status, v_customer, v_label, v_test_mode
    from public.movie_shop_orders o
    where o.payment_reference = v_reference;
    if not found then
      raise exception 'No Venus payment uses that reference.' using errcode = 'P0002';
    end if;
    if v_test_mode then
      raise exception 'Test-mode payments are not real charges and cannot be refunded.' using errcode = '22023';
    end if;
    v_source := 'movie_shop';
  end if;

  if v_status <> 'paid' then
    raise exception 'Only verified, paid payments can be refunded.' using errcode = '22023';
  end if;

  select coalesce(sum(r.amount_kes), 0) into v_already
  from public.payment_refunds r where r.payment_reference = v_reference;
  if v_already + p_amount_kes > v_paid then
    raise exception 'Refunds cannot exceed the % paid (% already refunded).',
      private.format_kes(v_paid), private.format_kes(v_already) using errcode = '22023';
  end if;

  insert into public.payment_refunds
    (source, payment_reference, installment_id, movie_order_id, amount_kes, reason,
     provider_reference, refunded_at, recorded_by)
  values
    (v_source, v_reference, v_installment_id, v_movie_order_id, p_amount_kes, v_reason,
     nullif(btrim(coalesce(p_provider_reference, '')), ''), coalesce(p_refunded_at, now()), v_actor)
  returning id into v_refund_id;

  -- A fully refunded Movie Shop order must never be delivered afterwards.
  if v_source = 'movie_shop' and v_already + p_amount_kes = v_paid then
    update public.movie_shop_orders
       set fulfillment_status = 'cancelled'
     where id = v_movie_order_id
       and fulfillment_status in ('blocked_pending_rights', 'awaiting_delivery');
  end if;

  perform private.notify_user(v_customer, 'refund', 'Refund recorded',
    'A refund of ' || private.format_kes(p_amount_kes) || ' for ' || v_label
      || ' was processed. Your bank or M-Pesa statement may take a few days to show it.',
    '/workspace/payments', v_refund_id);

  return jsonb_build_object(
    'refund_id', v_refund_id,
    'source', v_source,
    'payment_reference', v_reference,
    'amount_kes', p_amount_kes,
    'refunded_total_kes', v_already + p_amount_kes,
    'paid_kes', v_paid
  );
end;
$$;

revoke all on function public.record_payment_refund(text, integer, text, text, timestamptz) from public, anon;
grant execute on function public.record_payment_refund(text, integer, text, text, timestamptz) to authenticated;

------------------------------------------------------------------------------
-- Audited service catalogue editing (owners and catalogue managers).
------------------------------------------------------------------------------
create or replace function public.save_service_catalog_entry(p_entry jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p_entry ->> 'id', '')::uuid;
  v_key text := lower(btrim(coalesce(p_entry ->> 'service_key', '')));
  v_title text := btrim(coalesce(p_entry ->> 'title', ''));
  v_description text := btrim(coalesce(p_entry ->> 'description', ''));
  v_category text := btrim(coalesce(p_entry ->> 'category', ''));
  v_icon text := btrim(coalesce(p_entry ->> 'icon', ''));
  v_billing text := coalesce(p_entry ->> 'billing_period', 'one_time');
  v_packages jsonb := coalesce(p_entry -> 'packages', '[]'::jsonb);
  v_sort integer := coalesce((p_entry ->> 'sort_order')::integer, 0);
  v_active boolean := coalesce((p_entry ->> 'is_active')::boolean, true);
  v_reason text := btrim(coalesce(p_reason, ''));
  v_clean jsonb := '[]'::jsonb;
  v_package jsonb;
  v_name text;
  v_price numeric;
  v_names text[] := '{}';
  v_row public.service_catalog%rowtype;
begin
  if not private.has_permission('catalogue.manage') then
    raise exception 'Only catalogue managers can change the service catalogue.' using errcode = '42501';
  end if;
  if char_length(v_reason) not between 5 and 300 then
    raise exception 'Give a short reason for this change (5 to 300 characters). It is stored in the audit log.' using errcode = '22023';
  end if;
  if char_length(v_title) not between 2 and 120 then
    raise exception 'The service title must be 2 to 120 characters.' using errcode = '22023';
  end if;
  if char_length(v_description) not between 10 and 600 then
    raise exception 'The description must be 10 to 600 characters.' using errcode = '22023';
  end if;
  if char_length(v_category) not between 2 and 60 then
    raise exception 'The category must be 2 to 60 characters.' using errcode = '22023';
  end if;
  if char_length(v_icon) not between 1 and 8 then
    raise exception 'Use a short icon (one emoji).' using errcode = '22023';
  end if;
  if v_billing not in ('one_time', 'monthly') then
    raise exception 'Billing must be one-time or monthly.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_packages) <> 'array' or jsonb_array_length(v_packages) > 6 then
    raise exception 'A service can have up to 6 packages.' using errcode = '22023';
  end if;
  if v_sort not between -100000 and 100000 then
    raise exception 'The sort order is out of range.' using errcode = '22023';
  end if;

  for v_package in select value from jsonb_array_elements(v_packages) loop
    v_name := btrim(coalesce(v_package ->> 'name', ''));
    if char_length(v_name) not between 1 and 40 then
      raise exception 'Each package needs a name of up to 40 characters.' using errcode = '22023';
    end if;
    if v_name = any (v_names) then
      raise exception 'Package names must be unique (% is repeated).', v_name using errcode = '22023';
    end if;
    v_names := v_names || v_name;
    begin
      v_price := (v_package ->> 'price_kes')::numeric;
    exception when others then
      raise exception 'Enter a whole-shilling price for the % package.', v_name using errcode = '22023';
    end;
    if v_price is null or v_price <> trunc(v_price) or v_price < 0 or v_price > 100000000 then
      raise exception 'Enter a whole-shilling price between 0 and 100,000,000 for the % package.', v_name using errcode = '22023';
    end if;
    if char_length(coalesce(v_package ->> 'description', '')) > 160 then
      raise exception 'Keep the % package description under 160 characters.', v_name using errcode = '22023';
    end if;
    v_clean := v_clean || jsonb_build_array(jsonb_build_object(
      'name', v_name,
      'price_kes', v_price::integer,
      'description', btrim(coalesce(v_package ->> 'description', ''))
    ));
  end loop;

  perform set_config('venus.audit_reason', v_reason, true);

  if v_id is null then
    if v_key !~ '^[a-z0-9-]{2,60}$' or v_key = 'other' then
      raise exception 'Use a service key of 2 to 60 lowercase letters, numbers or hyphens.' using errcode = '22023';
    end if;
    insert into public.service_catalog
      (service_key, title, description, category, icon, billing_period, packages, sort_order, is_active)
    values
      (v_key, v_title, v_description, v_category, v_icon, v_billing, v_clean, v_sort, v_active)
    returning * into v_row;
  else
    update public.service_catalog
       set title = v_title,
           description = v_description,
           category = v_category,
           icon = v_icon,
           billing_period = v_billing,
           packages = v_clean,
           sort_order = v_sort,
           is_active = v_active
     where id = v_id
    returning * into v_row;
    if not found then
      raise exception 'Service not found.' using errcode = 'P0002';
    end if;
  end if;

  perform set_config('venus.audit_reason', '', true);
  return to_jsonb(v_row);
end;
$$;

revoke all on function public.save_service_catalog_entry(jsonb, text) from public, anon;
grant execute on function public.save_service_catalog_entry(jsonb, text) to authenticated;

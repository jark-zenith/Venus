-- ATIR Network: real data, minutes and SMS, paid in shillings to ATIR's own till. Venus Coins are never involved.
-- Target project: Earth 3000 (tfymvstmvnchbmiyanzp) only. Orders are written only by the atir-pay functions and the owner.
update public.travel_stops set name = 'ATIR Network' where id = 'artir-networks';
update public.buildings set public_name = 'ATIR Network' where id = 'artir-networks' and owner_id is null;
update public.city_agents set role = 'Host at ATIR Network', greeting = 'Welcome to ATIR Network. I''m Safi, the AI host. Are you looking for data, minutes or SMS?',
  persona = 'You are Safi, the AI host of ATIR Network, the data center of Venus City. Its motto is Connect, Browse, Enjoy. ATIR sells data, minutes and SMS for Safaricom numbers, paid in Kenyan shillings with M-Pesa, never in Venus Coins. The offers and prices are in the city facts under atir; quote them exactly. People choose an offer and type their number at the Data shop desk or on the ATIR screen, never to you. You cannot take a payment, see an order or send a bundle. Ask anyone who seems young to check with the adult who pays. You also explain how real networks carry messages.' where id = 'artir-networks';
create or replace function private.assert_name_allowed(p text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() and regexp_replace(lower(p), '[^a-z0-9]', '', 'g') ~ '(venushq|venuswork|venuscity|venustower|pruden|deoncub|deonindustries|teravex|jasvo|artirnetworks|atirnetwork|techhouse|venuscinema)' then
    raise exception 'That name is reserved for the city owner' using errcode = '42501';
  end if;
end $$;

create table public.atir_packages (
  id uuid primary key default gen_random_uuid(), category text not null check (category in ('hot','unlimited','minutes','sms')),
  title text not null check (char_length(title) between 2 and 40), validity text not null check (char_length(validity) between 2 and 40), price_kes integer not null check (price_kes between 1 and 100000),
  once_a_day boolean not null default false, active boolean not null default true, sort smallint not null default 0
);
insert into public.atir_packages (category, title, validity, price_kes, once_a_day, sort) values
('hot','1GB','1 hour',19,true,1),('hot','250MB','24 hours',20,true,2),('hot','350MB','7 days',49,true,3),('hot','1.5GB','3 hours',50,true,4),('hot','1.25GB','till midnight',55,true,5),('hot','1GB','24 hours',99,true,6),
('unlimited','1GB','1 hour',23,false,1),('unlimited','1.5GB','3 hours',52,false,2),('unlimited','2GB','24 hours',110,false,3),
('minutes','45 minutes','3 hours',22,false,1),('minutes','43 minutes','3 hours',22,false,2),('minutes','50 minutes','till midnight',51,false,3),('minutes','200 Credo','till midnight',54,false,4),('minutes','250 minutes','7 days',220,false,5),
('sms','20 SMS','daily',5,false,1),('sms','200 SMS','daily',10,false,2),('sms','100 SMS','weekly',21,false,3),('sms','1,000 SMS','weekly',30,false,4),('sms','1,500 SMS','monthly',105,false,5);
alter table public.atir_packages enable row level security;
revoke all on public.atir_packages from public, anon, authenticated;
grant select on public.atir_packages to anon, authenticated;
create policy "offers are public" on public.atir_packages for select to anon, authenticated using (active or (select private.is_admin()));
alter table public.city_settings add column atir_till text not null default '1788861' check (atir_till ~ '^[0-9]{5,8}$');

create table public.atir_orders (
  id uuid primary key default gen_random_uuid(), reference text not null unique default 'ATIR-' || replace(gen_random_uuid()::text, '-', ''),
  user_id uuid references public.profiles (id) on delete set null, package_id uuid references public.atir_packages (id) on delete set null,
  -- What was bought and its price at that moment, whatever changes later.
  category text not null, title text not null, validity text not null, price_kes integer not null, once_a_day boolean not null, phone text not null check (phone ~ '^\+254[17][0-9]{8}$'),
  method text not null check (method in ('prompt','till')), status text not null default 'pending' check (status in ('pending','paid','review','delivered','failed','cancelled')),
  checkout_request_id text unique, receipt text unique check (receipt ~ '^[A-Z0-9]{8,14}$'), code_from_user text check (code_from_user ~ '^[A-Z0-9]{8,14}$'),
  created_at timestamptz not null default now(), paid_at timestamptz, delivered_at timestamptz
);
create index atir_orders_open on public.atir_orders (created_at) where status in ('pending','paid','review');
create index atir_orders_phone on public.atir_orders (phone, package_id, paid_at); create index atir_orders_user on public.atir_orders (user_id, created_at desc);
alter table public.atir_orders enable row level security;
revoke all on public.atir_orders from public, anon, authenticated;

create function private.nairobi_day(t timestamptz) returns date language sql immutable set search_path = '' as $$ select (t at time zone 'Africa/Nairobi')::date $$;
/* A daily offer already paid for by this number today. */
create function private.atir_used(p_package uuid, p_phone text, p_not uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.atir_orders where package_id = p_package and phone = p_phone and status in ('paid','delivered','review') and private.nairobi_day(paid_at) = private.nairobi_day(now()) and id is distinct from p_not)
$$;
create function public.atir_create_order(p_user uuid, p_package uuid, p_phone text, p_price int, p_method text) returns public.atir_orders language plpgsql security definer set search_path = '' as $$
declare v_phone text := private.normalize_ke_phone(p_phone); k public.atir_packages; o public.atir_orders;
begin
  if not private.user_has_access(p_user) then raise exception 'Venus City is not open to this account' using errcode = '42501'; end if;
  if v_phone is null then raise exception 'Enter a Safaricom number, such as 0712 345 678' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('atir:' || v_phone, 0)); perform pg_advisory_xact_lock(hashtextextended('atir-user:' || p_user, 0));
  select * into k from public.atir_packages where id = p_package and active; if not found then raise exception 'That offer is not available' using errcode = '22023'; end if;
  if p_price is distinct from k.price_kes then raise exception 'The price has changed. Please check it and try again' using errcode = '22023'; end if;
  if k.once_a_day and private.atir_used(k.id, v_phone, null) then raise exception 'This number has already had this offer today. It can be bought again tomorrow' using errcode = 'P0003'; end if;
  if p_method = 'till' then -- asking again shows the same order
    select * into o from public.atir_orders where user_id = p_user and package_id = k.id and phone = v_phone and method = 'till' and status = 'pending' and price_kes = k.price_kes and created_at > now() - interval '12 hours' limit 1; if found then return o; end if;
  elsif exists (select 1 from public.atir_orders where phone = v_phone and method = 'prompt' and status = 'pending' and created_at > now() - interval '2 minutes') then raise exception 'A payment is already waiting on that phone. Finish it or wait two minutes' using errcode = 'P0002';
  elsif (select count(*) from public.atir_orders where phone = v_phone and method = 'prompt' and status in ('pending','failed') and created_at > now() - interval '1 hour') >= 4 then raise exception 'Too many unpaid prompts to that number. Please try again in an hour' using errcode = 'P0002'; end if;
  if (select count(*) from public.atir_orders where user_id = p_user and status in ('pending','failed') and created_at > now() - interval '1 hour') >= 10 then raise exception 'You have several unpaid orders. Please pay or wait an hour' using errcode = 'P0002'; end if;
  insert into public.atir_orders (user_id, package_id, category, title, validity, price_kes, once_a_day, phone, method) values (p_user, k.id, k.category, k.title, k.validity, k.price_kes, k.once_a_day, v_phone, p_method) returning * into o;
  return o;
end $$;
create function public.atir_save_request(p_reference text, p_checkout text) returns void language sql security definer set search_path = '' as
$$ update public.atir_orders set checkout_request_id = p_checkout where reference = p_reference and method = 'prompt' and checkout_request_id is null $$;
create function public.atir_fail(p_reference text) returns void language sql security definer set search_path = '' as $$ update public.atir_orders set status = 'failed' where reference = p_reference and method = 'prompt' and status = 'pending' $$;
-- Only the Daraja callback reaches this. A wrong amount, or a second payment for a once-a-day offer, goes to the owner to sort out.
create function public.atir_finish(p_reference text, p_checkout text, p_paid boolean, p_receipt text, p_amount_kes numeric) returns text language plpgsql security definer set search_path = '' as $$
declare o public.atir_orders; r text := upper(btrim(coalesce(p_receipt, ''))); s text;
begin
  select * into o from public.atir_orders where reference = p_reference and method = 'prompt' for update;
  if not found or coalesce(p_checkout, '') = '' or (o.checkout_request_id is not null and o.checkout_request_id <> p_checkout) then return 'unknown'; end if;
  if o.status not in ('pending','failed') then return o.status; end if; -- a repeated call changes nothing
  if not p_paid then update public.atir_orders set status = 'failed', checkout_request_id = p_checkout where id = o.id; return 'failed'; end if;
  perform pg_advisory_xact_lock(hashtextextended('atir:' || o.phone, 0));
  s := case when r !~ '^[A-Z0-9]{8,14}$' or p_amount_kes is distinct from o.price_kes::numeric or exists (select 1 from public.atir_orders where receipt = r) or (o.once_a_day and private.atir_used(o.package_id, o.phone, o.id)) then 'review' else 'paid' end;
  update public.atir_orders set status = s, checkout_request_id = p_checkout, paid_at = now(), receipt = case when r ~ '^[A-Z0-9]{8,14}$' and not exists (select 1 from public.atir_orders where receipt = r) then r end where id = o.id;
  return s;
end $$;

create function public.my_atir_orders() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x), '[]') from (select id, reference, category, title, validity, price_kes, phone, method, case when status = 'review' then 'paid' else status end as status, code_from_user is not null as code_sent, created_at from public.atir_orders where user_id = auth.uid() order by created_at desc limit 20) x
$$;
-- After paying at the till by hand, a User can send the M-Pesa code so ATIR finds the payment. It proves nothing by itself.
create function public.atir_send_code(p_order uuid, p_code text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_user(); c text := upper(btrim(coalesce(p_code, '')));
begin
  if c !~ '^[A-Z0-9]{8,14}$' then raise exception 'Enter the code from the M-Pesa message, such as TAB1C2D3E4' using errcode = '22023'; end if;
  update public.atir_orders set code_from_user = c where id = p_order and user_id = v and method = 'till' and status = 'pending'; if not found then raise exception 'That order is not waiting for payment'; end if;
end $$;

create function public.admin_atir_orders() returns table (id uuid, reference text, buyer text, title text, validity text, category text, price_kes integer, phone text, method text, status text, receipt text, code_from_user text, created_at timestamptz, paid_at timestamptz) language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query select o.id, o.reference, p.display_name::text, o.title, o.validity, o.category, o.price_kes, o.phone, o.method, o.status, o.receipt, o.code_from_user, o.created_at, o.paid_at from public.atir_orders o left join public.profiles p on p.id = o.user_id
    where o.status <> 'failed' order by case o.status when 'paid' then 0 when 'review' then 1 when 'pending' then 2 else 3 end, o.created_at limit 300;
end $$;
-- Prompt orders can be delivered only after the callback. Till orders need the M-Pesa code the owner sees in their own till messages.
create function public.admin_atir_deliver(p_order uuid, p_receipt text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin(); o public.atir_orders; r text := nullif(upper(btrim(coalesce(p_receipt, ''))), '');
begin
  select * into o from public.atir_orders where id = p_order for update; if not found then raise exception 'Order not found'; end if;
  if o.status = 'pending' and o.method = 'till' then
    if r is null or r !~ '^[A-Z0-9]{8,14}$' then raise exception 'Enter the M-Pesa code from your till message' using errcode = '22023'; end if;
    if exists (select 1 from public.atir_orders where receipt = r) then raise exception 'That M-Pesa code was already used for another order' using errcode = '23505'; end if;
    if o.once_a_day and private.atir_used(o.package_id, o.phone, o.id) then raise exception 'This number has already had this offer today' using errcode = 'P0003'; end if;
    update public.atir_orders set status = 'delivered', receipt = r, paid_at = now(), delivered_at = now() where id = o.id;
  elsif o.status in ('paid','review') then update public.atir_orders set status = 'delivered', delivered_at = now() where id = o.id;
  else raise exception 'This order has not been paid'; end if;
  perform private.note_admin(v, 'atir_deliver', o.reference, jsonb_build_object('offer', o.title, 'shillings', o.price_kes));
end $$;
create function public.admin_atir_cancel(p_order uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin(); t text; w text := btrim(coalesce(p_reason, ''));
begin
  if char_length(w) not between 3 and 200 then raise exception 'Give a reason of 3 to 200 characters' using errcode = '22023'; end if;
  update public.atir_orders set status = 'cancelled' where id = p_order and status in ('pending','review','paid') returning reference into t; if t is null then raise exception 'That order cannot be cancelled'; end if;
  perform private.note_admin(v, 'atir_cancel', t, jsonb_build_object('reason', w));
end $$;
create function public.admin_atir_save(p_id uuid, p_category text, p_title text, p_validity text, p_price int, p_once boolean, p_active boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin();
begin
  if p_id is null then insert into public.atir_packages (category, title, validity, price_kes, once_a_day, active, sort) values (p_category, btrim(p_title), btrim(p_validity), p_price, coalesce(p_once, false), coalesce(p_active, true), (select coalesce(max(sort), 0) + 1 from public.atir_packages where category = p_category));
  else update public.atir_packages set category = p_category, title = btrim(p_title), validity = btrim(p_validity), price_kes = p_price, once_a_day = coalesce(p_once, false), active = coalesce(p_active, true) where id = p_id; if not found then raise exception 'Offer not found'; end if; end if;
  perform private.note_admin(v, 'atir_offer', coalesce(p_id::text, 'new'), jsonb_build_object('offer', btrim(p_title), 'shillings', p_price, 'active', p_active));
end $$;

-- The hosts now also know the trains, ATIR's offers and Jasvo AI.
create or replace function public.city_facts() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'credits_per_us_dollar', 1000,
    'topups_open', (select payments_enabled from public.city_settings),
    'buildings_for_sale', (select count(*) from public.buildings where status = 'available'),
    'cheapest_building_credits', (select min(price_credits) from public.buildings where status = 'available'),
    'cub_stops', (select coalesce(jsonb_agg(name order by name), '[]') from public.travel_stops),
    'transport', (select jsonb_build_object('cubs_running', cabs_open, 'cub_fare', cab_base || ' coins plus ' || cab_per_100m || ' for every 100 m', 'subway_running', subway_open, 'subway_fare_coins', subway_fare) from public.city_settings),
    'subway_stations', (select jsonb_agg(name order by sort) from public.subway_stations),
    'atir', (select coalesce(jsonb_agg(jsonb_build_object('type', category, 'offer', title, 'lasts', validity, 'shillings', price_kes, 'once_a_day', once_a_day) order by category, sort), '[]') from public.atir_packages where active),
    'jasvo', (select body from public.city_content where key = 'jasvo'),
    'services', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'about', description, 'credits', price_credits) order by name), '[]') from public.city_services where active),
    'hosts', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'role', role) order by sort), '[]') from public.city_agents where active),
    'listed_businesses', (select coalesce(jsonb_agg(jsonb_build_object('name', left(e.name, 60), 'category', e.category, 'summary', left(e.tagline, 140))), '[]')
      from (select name, category, tagline from public.enterprises where listed and not suspended order by created_at desc limit 20) e))
$$;

revoke all on function private.nairobi_day(timestamptz), private.atir_used(uuid,text,uuid), public.atir_create_order(uuid,uuid,text,int,text), public.atir_save_request(text,text), public.atir_fail(text), public.atir_finish(text,text,boolean,text,numeric), public.my_atir_orders(), public.atir_send_code(uuid,text),
  public.admin_atir_orders(), public.admin_atir_deliver(uuid,text), public.admin_atir_cancel(uuid,text), public.admin_atir_save(uuid,text,text,text,int,boolean,boolean) from public, anon, authenticated;
grant execute on function public.atir_create_order(uuid,uuid,text,int,text), public.atir_save_request(text,text), public.atir_fail(text), public.atir_finish(text,text,boolean,text,numeric) to service_role;
grant execute on function public.my_atir_orders(), public.atir_send_code(uuid,text), public.admin_atir_orders(), public.admin_atir_deliver(uuid,text), public.admin_atir_cancel(uuid,text), public.admin_atir_save(uuid,text,text,text,int,boolean,boolean) to authenticated;

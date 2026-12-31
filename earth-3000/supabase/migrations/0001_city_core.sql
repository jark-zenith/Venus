-- Earth 3000: Venus City. Core schema. Target project: tfymvstmvnchbmiyanzp only.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, anon;

-- ---------- Roles. Rows are added only by SQL; no sign-up path can create one.
create table public.city_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.city_admins enable row level security;
revoke all on public.city_admins from public, anon, authenticated;
grant select on public.city_admins to authenticated;
create policy "own admin row" on public.city_admins for select to authenticated using (user_id = (select auth.uid()));

create function private.is_admin() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.city_admins where user_id = (select auth.uid())) $$;

create function private.touch() returns trigger language plpgsql set search_path = '' as
$$ begin new.updated_at := now(); return new; end $$;

create function private.clean_name(p text, p_max int) returns text language plpgsql immutable set search_path = '' as $$
declare v text := regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g');
begin
  if char_length(v) < 2 or char_length(v) > p_max then
    raise exception 'Name must be 2 to % characters', p_max using errcode = '22023';
  end if;
  if v ~ '[[:cntrl:]<>]' then raise exception 'Name contains characters that are not allowed' using errcode = '22023'; end if;
  return v;
end $$;

-- Stops players from posing as the owner's brands.
create function private.assert_name_allowed(p text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() and regexp_replace(lower(p), '[^a-z0-9]', '', 'g') ~ '(venushq|venuswork|venuscity|venustower|pruden|deoncub)' then
    raise exception 'That name is reserved for the city owner' using errcode = '42501';
  end if;
end $$;

-- ---------- Players. Public card and private settings are separate tables.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 2 and 40),
  appearance jsonb not null default '{}' check (jsonb_typeof(appearance) = 'object' and pg_column_size(appearance) < 2048),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.profile_private (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  preferences jsonb not null default '{}' check (jsonb_typeof(preferences) = 'object' and pg_column_size(preferences) < 4096),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
alter table public.profile_private enable row level security;
revoke all on public.profiles, public.profile_private from public, anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, appearance) on public.profiles to authenticated;
grant select on public.profile_private to authenticated;
grant update (preferences) on public.profile_private to authenticated;
create policy "players see player cards" on public.profiles for select to authenticated using (true);
create policy "players edit own card" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "own settings read" on public.profile_private for select to authenticated using (user_id = (select auth.uid()));
create policy "own settings edit" on public.profile_private for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create trigger touch before update on public.profiles for each row execute function private.touch();
create trigger touch before update on public.profile_private for each row execute function private.touch();

-- ---------- Enterprises: one identity, listed in the directory, attached to buildings and assets.
create table public.enterprises (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  tagline text not null default '' check (char_length(tagline) <= 140),
  description text not null default '' check (char_length(description) <= 2000),
  category text not null check (category in ('design','software','marketing','writing','video','business','education','other')),
  website text check (website is null or (website ~* '^https://[^\s<>"]+$' and char_length(website) <= 300)),
  starting_price_usd integer check (starting_price_usd between 0 and 1000000),
  delivery_days integer check (delivery_days between 1 and 365),
  listed boolean not null default false,
  suspended boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index enterprises_name_key on public.enterprises (lower(name));
create index enterprises_owner on public.enterprises (owner_id);
create trigger touch before update on public.enterprises for each row execute function private.touch();

-- ---------- Buildings and other assets
create table public.buildings (
  id text primary key check (id ~ '^[a-z0-9-]{3,40}$'),
  district text not null default 'central',
  price_credits bigint not null check (price_credits > 0),
  status text not null default 'available' check (status in ('available','owned','reserved')),
  owner_id uuid references public.profiles (id) on delete set null,
  enterprise_id uuid references public.enterprises (id) on delete set null,
  public_name text check (public_name is null or char_length(public_name) between 2 and 60),
  updated_at timestamptz not null default now()
);
create index buildings_owner on public.buildings (owner_id);
create index buildings_enterprise on public.buildings (enterprise_id);
create trigger touch before update on public.buildings for each row execute function private.touch();

create table public.city_assets (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('vehicle','billboard','kiosk')),
  enterprise_id uuid references public.enterprises (id) on delete cascade,
  label text not null default '' check (char_length(label) <= 60),
  created_at timestamptz not null default now()
);
create index city_assets_enterprise on public.city_assets (enterprise_id);

alter table public.enterprises enable row level security;
alter table public.buildings enable row level security;
alter table public.city_assets enable row level security;
revoke all on public.enterprises, public.buildings, public.city_assets from public, anon, authenticated;
-- owner_id is deliberately not granted: who owns what is shown through "mine" flags only.
grant select (id, name, tagline, description, category, website, starting_price_usd, delivery_days, listed, suspended, created_at) on public.enterprises to anon, authenticated;
grant select (id, district, price_credits, status, enterprise_id, public_name) on public.buildings to anon, authenticated;
grant select on public.city_assets to anon, authenticated;
create function private.owns_enterprise(p uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.enterprises where id = p and owner_id = (select auth.uid())) $$;
create policy "active enterprises" on public.enterprises for select to anon using (not suspended);
create policy "active or own enterprises" on public.enterprises for select to authenticated using (not suspended or (select private.is_admin()) or private.owns_enterprise(id));
create policy "buildings are public" on public.buildings for select to anon, authenticated using (true);
create policy "assets are public" on public.city_assets for select to anon, authenticated using (true);

-- The name on every sign is looked up from the enterprise, so one rename changes them all.
create view public.city_buildings with (security_invoker = true) as
  select b.id, b.district, b.price_credits, b.status, b.enterprise_id, coalesce(e.name, b.public_name) as display_name
  from public.buildings b left join public.enterprises e on e.id = b.enterprise_id;
create view public.city_asset_labels with (security_invoker = true) as
  select a.id, a.kind, a.enterprise_id, coalesce(e.name, a.label) as display_name
  from public.city_assets a left join public.enterprises e on e.id = a.enterprise_id;
revoke all on public.city_buildings, public.city_asset_labels from public, anon, authenticated;
grant select on public.city_buildings, public.city_asset_labels to anon, authenticated;

-- ---------- Wallet: an append-only ledger. The balance is only ever changed by the ledger trigger.
create table public.wallets (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  balance bigint not null default 0 check (balance >= 0)
);
create table public.wallet_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.wallets (user_id) on delete restrict,
  amount bigint not null check (amount <> 0),
  kind text not null check (kind in ('topup','building','service','travel','refund')),
  reference text not null,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  check ((kind in ('topup','refund')) = (amount > 0))
);
create index wallet_ledger_user on public.wallet_ledger (user_id, id desc);
create function private.apply_ledger() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.wallets set balance = balance + new.amount where user_id = new.user_id and balance + new.amount >= 0;
  if not found then raise exception 'Not enough city credits' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger apply_ledger before insert on public.wallet_ledger for each row execute function private.apply_ledger();
create function private.ledger_is_final() returns trigger language plpgsql set search_path = '' as
$$ begin raise exception 'The wallet ledger cannot be changed' using errcode = '42501'; end $$;
create trigger ledger_is_final before update or delete on public.wallet_ledger for each row execute function private.ledger_is_final();
create trigger ledger_no_truncate before truncate on public.wallet_ledger execute function private.ledger_is_final();

create table public.city_settings (
  id boolean primary key default true check (id),
  payments_enabled boolean not null default false,
  payment_mode text not null default 'test' check (payment_mode in ('test','live')),
  provider text, seller_country text, charge_currency text check (charge_currency ~ '^[A-Z]{3}$'),
  charge_minor_per_usd integer check (charge_minor_per_usd > 0),
  check (not payments_enabled or (provider is not null and seller_country is not null and charge_currency is not null and charge_minor_per_usd is not null))
);
insert into public.city_settings default values;

create table public.topups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.wallets (user_id) on delete restrict,
  usd integer not null check (usd between 1 and 500),
  credits bigint generated always as (usd::bigint * 1000) stored,
  currency text not null, amount_minor bigint not null check (amount_minor > 0),
  mode text not null check (mode in ('test','live')),
  reference text not null unique,
  provider_transaction_id text unique,
  status text not null default 'pending' check (status in ('pending','paid','failed','review')),
  created_at timestamptz not null default now(), paid_at timestamptz
);
create index topups_user on public.topups (user_id);

create table public.city_services (
  id text primary key, name text not null, description text not null,
  price_credits bigint not null check (price_credits > 0), active boolean not null default true
);
create table public.travel_stops (
  id text primary key, name text not null, x real not null, z real not null
);
create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete restrict,
  kind text not null check (kind in ('building','service','travel')),
  item_id text not null, credits bigint not null check (credits > 0),
  created_at timestamptz not null default now()
);
create index purchases_user on public.purchases (user_id);

alter table public.wallets enable row level security;
alter table public.wallet_ledger enable row level security;
alter table public.city_settings enable row level security;
alter table public.topups enable row level security;
alter table public.city_services enable row level security;
alter table public.travel_stops enable row level security;
alter table public.purchases enable row level security;
revoke all on public.wallets, public.wallet_ledger, public.city_settings, public.topups, public.city_services, public.travel_stops, public.purchases from public, anon, authenticated;
grant select on public.wallets, public.wallet_ledger, public.topups, public.purchases to authenticated;
grant select on public.city_settings, public.city_services, public.travel_stops to anon, authenticated;
create policy "own wallet" on public.wallets for select to authenticated using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "own ledger" on public.wallet_ledger for select to authenticated using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "own topups" on public.topups for select to authenticated using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "own purchases" on public.purchases for select to authenticated using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "settings are public" on public.city_settings for select to anon, authenticated using (true);
create policy "services are public" on public.city_services for select to anon, authenticated using (active or (select private.is_admin()));
create policy "stops are public" on public.travel_stops for select to anon, authenticated using (true);

create table public.admin_log (
  id bigint generated always as identity primary key,
  admin_id uuid not null, action text not null, target text not null, details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
alter table public.admin_log enable row level security;
revoke all on public.admin_log from public, anon, authenticated;
grant select on public.admin_log to authenticated;
create policy "admins read log" on public.admin_log for select to authenticated using ((select private.is_admin()));

-- ---------- New player
create function private.new_player() returns trigger language plpgsql security definer set search_path = '' as $$
declare v text := left(regexp_replace(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '[[:cntrl:]<>]', '', 'g'), 40);
begin
  if char_length(btrim(v)) < 2 then v := 'Citizen ' || left(new.id::text, 4); end if;
  insert into public.profiles (id, display_name) values (new.id, v);
  insert into public.profile_private (user_id) values (new.id);
  insert into public.wallets (user_id) values (new.id);
  return new;
end $$;
create trigger venus_city_new_player after insert on auth.users for each row execute function private.new_player();

-- ---------- Actions
create function private.require_user() returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid := auth.uid();
begin if v is null then raise exception 'Please sign in first' using errcode = '42501'; end if; return v; end $$;
create function private.require_admin() returns uuid language plpgsql stable set search_path = '' as $$
begin if not private.is_admin() then raise exception 'City owner access only' using errcode = '42501'; end if; return auth.uid(); end $$;

-- Takes credits and records the purchase. p_key makes a retried click harmless.
create function private.spend(p_user uuid, p_kind text, p_item text, p_credits bigint, p_key uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_key text := p_user || ':' || p_key; v_old public.wallet_ledger;
begin
  if p_key is null then raise exception 'Missing request key' using errcode = '22023'; end if;
  perform 1 from public.wallets where user_id = p_user for update;
  select * into v_old from public.wallet_ledger where idempotency_key = v_key;
  if found then
    if v_old.kind <> p_kind or v_old.reference <> p_item then raise exception 'Request key already used' using errcode = '22023'; end if;
    return false;
  end if;
  insert into public.wallet_ledger (user_id, amount, kind, reference, idempotency_key) values (p_user, -p_credits, p_kind, p_item, v_key);
  insert into public.purchases (user_id, kind, item_id, credits) values (p_user, p_kind, p_item, p_credits);
  return true;
end $$;

create function public.save_enterprise(p_id uuid, p_name text, p_tagline text, p_description text, p_category text,
  p_website text, p_starting_price_usd int, p_delivery_days int, p_listed boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); v_name text := private.clean_name(p_name, 60); v_id uuid;
begin
  if p_id is null then
    perform private.assert_name_allowed(v_name);
    perform 1 from public.profiles where id = v_user for update;
    if (select count(*) from public.enterprises where owner_id = v_user) >= 10 then raise exception 'You can have up to 10 businesses'; end if;
    insert into public.enterprises (owner_id, name, tagline, description, category, website, starting_price_usd, delivery_days, listed)
    values (v_user, v_name, btrim(coalesce(p_tagline, '')), btrim(coalesce(p_description, '')), p_category, nullif(btrim(p_website), ''), p_starting_price_usd, p_delivery_days, coalesce(p_listed, false))
    returning id into v_id;
  else
    if not exists (select 1 from public.enterprises where id = p_id and owner_id = v_user and name = v_name) then perform private.assert_name_allowed(v_name); end if;
    update public.enterprises set name = v_name, tagline = btrim(coalesce(p_tagline, '')), description = btrim(coalesce(p_description, '')),
      category = p_category, website = nullif(btrim(p_website), ''), starting_price_usd = p_starting_price_usd, delivery_days = p_delivery_days, listed = coalesce(p_listed, false)
    where id = p_id and owner_id = v_user returning id into v_id;
    if v_id is null then raise exception 'Business not found' using errcode = '42501'; end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'That business name is taken' using errcode = '23505';
end $$;

create function public.buy_building(p_building text, p_expected_price bigint, p_key uuid, p_name text default null, p_enterprise uuid default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); b public.buildings; v_name text;
begin
  select * into b from public.buildings where id = p_building for update;
  if not found then raise exception 'Building not found'; end if;
  if exists (select 1 from public.wallet_ledger where idempotency_key = v_user || ':' || p_key and kind = 'building' and reference = p_building) then return b.id; end if;
  if b.status <> 'available' then raise exception 'This building is not for sale'; end if;
  if b.price_credits is distinct from p_expected_price then raise exception 'The price has changed. Please check it and try again'; end if;
  if p_enterprise is not null and not private.owns_enterprise(p_enterprise) then raise exception 'That is not your business' using errcode = '42501'; end if;
  if p_enterprise is null and p_name is not null then v_name := private.clean_name(p_name, 60); perform private.assert_name_allowed(v_name); end if;
  perform private.spend(v_user, 'building', p_building, b.price_credits, p_key);
  update public.buildings set status = 'owned', owner_id = v_user, enterprise_id = p_enterprise, public_name = v_name where id = p_building;
  return b.id;
end $$;

-- Renaming a building that carries an enterprise renames the enterprise, so every sign and asset follows.
create function public.rename_building(p_building text, p_name text) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); b public.buildings; v_name text := private.clean_name(p_name, 60); n integer;
begin
  select * into b from public.buildings where id = p_building and (owner_id = v_user or private.is_admin()) for update;
  if not found then raise exception 'You do not own this building' using errcode = '42501'; end if;
  perform private.assert_name_allowed(v_name);
  if b.enterprise_id is null then update public.buildings set public_name = v_name where id = b.id; return 1; end if;
  if not (private.owns_enterprise(b.enterprise_id) or private.is_admin()) then raise exception 'That is not your business' using errcode = '42501'; end if;
  update public.enterprises set name = v_name where id = b.enterprise_id;
  select (select count(*) from public.buildings where enterprise_id = b.enterprise_id) + (select count(*) from public.city_assets where enterprise_id = b.enterprise_id) into n;
  return n;
exception when unique_violation then raise exception 'That business name is taken' using errcode = '23505';
end $$;

create function public.attach_building(p_building text, p_enterprise uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user();
begin
  if p_enterprise is not null and not private.owns_enterprise(p_enterprise) then raise exception 'That is not your business' using errcode = '42501'; end if;
  update public.buildings set enterprise_id = p_enterprise where id = p_building and owner_id = v_user;
  if not found then raise exception 'You do not own this building' using errcode = '42501'; end if;
end $$;

create function public.my_city() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'is_admin', private.is_admin(),
    'balance', coalesce((select balance from public.wallets where user_id = auth.uid()), 0),
    'buildings', coalesce((select jsonb_agg(id order by id) from public.buildings where owner_id = auth.uid()), '[]'),
    'enterprises', coalesce((select jsonb_agg(to_jsonb(e) - 'owner_id' order by e.created_at) from public.enterprises e where owner_id = auth.uid()), '[]'))
$$;

create function public.buy_service(p_service text, p_expected_price bigint, p_key uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); s public.city_services;
begin
  select * into s from public.city_services where id = p_service and active;
  if not found then raise exception 'Service not available'; end if;
  if s.price_credits is distinct from p_expected_price then raise exception 'The price has changed. Please check it and try again'; end if;
  perform private.spend(v_user, 'service', s.id, s.price_credits, p_key);
end $$;

-- Deon Cub fare: 50 credits, plus 10 for every started 100 m.
create function public.deon_cub_fare(p_from text, p_to text) returns bigint language sql stable security definer set search_path = '' as $$
  select 50 + 10 * ceil(sqrt(power(a.x - b.x, 2) + power(a.z - b.z, 2)) / 100)::bigint
  from public.travel_stops a, public.travel_stops b where a.id = p_from and b.id = p_to and a.id <> b.id
$$;
create function public.ride_deon_cub(p_from text, p_to text, p_key uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); v_fare bigint := public.deon_cub_fare(p_from, p_to);
begin
  if v_fare is null then raise exception 'Choose two different stops'; end if;
  perform private.spend(v_user, 'travel', p_from || '>' || p_to, v_fare, p_key);
  return v_fare;
end $$;

-- ---------- Top-ups. Only the payment functions (service role) can call these.
create function public.create_topup(p_user uuid, p_usd int) returns public.topups
language plpgsql security definer set search_path = '' as $$
declare s public.city_settings; t public.topups;
begin
  select * into s from public.city_settings;
  if not s.payments_enabled then raise exception 'Top-ups are not open yet'; end if;
  insert into public.topups (user_id, usd, currency, amount_minor, mode, reference)
  values (p_user, p_usd, s.charge_currency, p_usd::bigint * s.charge_minor_per_usd, s.payment_mode, 'VCITY-' || replace(gen_random_uuid()::text, '-', ''))
  returning * into t;
  return t;
end $$;
create function public.confirm_topup(p_reference text, p_transaction text, p_amount_minor bigint, p_currency text, p_mode text) returns text
language plpgsql security definer set search_path = '' as $$
declare t public.topups;
begin
  select * into t from public.topups where reference = p_reference for update;
  if not found then return 'unknown'; end if;
  if t.status = 'paid' then return 'already_paid'; end if;
  if t.status = 'review' then return 'review'; end if;
  if coalesce(p_transaction, '') = '' or t.amount_minor is distinct from p_amount_minor or t.currency is distinct from p_currency or t.mode is distinct from p_mode then
    update public.topups set status = 'review' where id = t.id; return 'review';
  end if;
  insert into public.wallet_ledger (user_id, amount, kind, reference, idempotency_key) values (t.user_id, t.credits, 'topup', t.reference, 'topup:' || t.reference);
  update public.topups set status = 'paid', provider_transaction_id = p_transaction, paid_at = now() where id = t.id;
  return 'paid';
end $$;
create function public.fail_topup(p_reference text) returns void language sql security definer set search_path = '' as
$$ update public.topups set status = 'failed' where reference = p_reference and status = 'pending' $$;

-- ---------- Owner control room
create function public.admin_overview() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'players', (select count(*) from public.profiles),
    'credits_held', (select coalesce(sum(balance), 0) from public.wallets),
    'owned_buildings', coalesce((select jsonb_agg(x) from (select b.id, b.status, b.price_credits, coalesce(e.name, b.public_name) as name, p.display_name as owner
       from public.buildings b left join public.enterprises e on e.id = b.enterprise_id left join public.profiles p on p.id = b.owner_id
       where b.status <> 'available' order by b.updated_at desc limit 200) x), '[]'),
    'businesses', coalesce((select jsonb_agg(x) from (select e.id, e.name, e.category, e.listed, e.suspended, p.display_name as owner
       from public.enterprises e join public.profiles p on p.id = e.owner_id order by e.created_at desc limit 200) x), '[]'),
    'purchases', coalesce((select jsonb_agg(x) from (select u.kind, u.item_id, u.credits, u.created_at, p.display_name as player
       from public.purchases u join public.profiles p on p.id = u.user_id order by u.created_at desc limit 200) x), '[]'),
    'ledger', coalesce((select jsonb_agg(x) from (select l.id, l.amount, l.kind, l.reference, l.created_at, p.display_name as player
       from public.wallet_ledger l join public.profiles p on p.id = l.user_id order by l.id desc limit 200) x), '[]'),
    'topups', coalesce((select jsonb_agg(x) from (select t.reference, t.usd, t.currency, t.amount_minor, t.status, t.mode, t.created_at, p.display_name as player
       from public.topups t join public.profiles p on p.id = t.user_id order by t.created_at desc limit 200) x), '[]'));
end $$;
create function public.admin_set_building(p_building text, p_price bigint, p_for_sale boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin(); b public.buildings;
begin
  select * into b from public.buildings where id = p_building for update;
  if not found then raise exception 'Building not found'; end if;
  if b.status = 'owned' then raise exception 'This building already has an owner'; end if;
  update public.buildings set price_credits = p_price, status = case when p_for_sale then 'available' else 'reserved' end where id = p_building;
  insert into public.admin_log (admin_id, action, target, details) values (v, 'set_building', p_building, jsonb_build_object('price', p_price, 'for_sale', p_for_sale));
end $$;
create function public.admin_suspend_enterprise(p_id uuid, p_suspended boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin();
begin
  update public.enterprises set suspended = p_suspended where id = p_id;
  if not found then raise exception 'Business not found'; end if;
  insert into public.admin_log (admin_id, action, target, details) values (v, 'suspend_enterprise', p_id::text, jsonb_build_object('suspended', p_suspended));
end $$;

-- ---------- Who may call what
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_admin(), private.owns_enterprise(uuid) to anon, authenticated;
grant execute on function public.save_enterprise(uuid,text,text,text,text,text,int,int,boolean), public.buy_building(text,bigint,uuid,text,uuid),
  public.rename_building(text,text), public.attach_building(text,uuid), public.my_city(), public.buy_service(text,bigint,uuid),
  public.ride_deon_cub(text,text,uuid), public.admin_overview(), public.admin_set_building(text,bigint,boolean), public.admin_suspend_enterprise(uuid,boolean) to authenticated;
grant execute on function public.deon_cub_fare(text,text) to anon, authenticated;
grant execute on function public.create_topup(uuid,int), public.confirm_topup(text,text,bigint,text,text), public.fail_topup(text) to service_role;
grant select on public.topups, public.city_settings to service_role;

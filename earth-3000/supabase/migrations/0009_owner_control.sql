-- The owner's wallet and city controls: an unlimited flag, coin grants, account locks, locked buildings, closed roads and prices.
-- "unlimited" is a flag, never a huge balance. Only SQL can set it; nothing a visitor calls touches city_admins.
alter table public.city_admins add column unlimited boolean not null default false;
update public.city_admins set unlimited = true where true;
create function private.is_unlimited(p_user uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.city_admins where user_id = p_user and unlimited) $$;

-- ---------- Only a confirmed payment or a grant from the owner can add coins. Both go through the same append-only ledger.
alter table public.wallet_ledger add column note text check (char_length(note) <= 200);
alter table public.wallet_ledger drop constraint wallet_ledger_kind_check, drop constraint wallet_ledger_check;
alter table public.wallet_ledger add constraint wallet_ledger_kind_check check (kind in ('topup','building','service','travel','refund','grant')),
  add constraint wallet_ledger_check check ((kind in ('topup','refund','grant')) = (amount > 0));

-- Purchases on the unlimited pass are recorded at full price but take nothing from a wallet.
alter table public.purchases add column unlimited boolean not null default false, add column request_key text unique;

create or replace function private.spend(p_user uuid, p_kind text, p_item text, p_credits bigint, p_key uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_key text := p_user || ':' || p_key; v_old public.wallet_ledger; v_done public.purchases;
begin
  if p_key is null then raise exception 'Missing request key' using errcode = '22023'; end if;
  perform 1 from public.wallets where user_id = p_user for update;
  select * into v_old from public.wallet_ledger where idempotency_key = v_key;
  if found then
    if v_old.kind <> p_kind or v_old.reference <> p_item then raise exception 'Request key already used' using errcode = '22023'; end if;
    return false;
  end if;
  select * into v_done from public.purchases where request_key = v_key;
  if found then
    if v_done.kind <> p_kind or v_done.item_id <> p_item then raise exception 'Request key already used' using errcode = '22023'; end if;
    return false;
  end if;
  if private.is_unlimited(p_user) then
    insert into public.purchases (user_id, kind, item_id, credits, unlimited, request_key) values (p_user, p_kind, p_item, p_credits, true, v_key);
    return true;
  end if;
  insert into public.wallet_ledger (user_id, amount, kind, reference, idempotency_key) values (p_user, -p_credits, p_kind, p_item, v_key);
  insert into public.purchases (user_id, kind, item_id, credits, request_key) values (p_user, p_kind, p_item, p_credits, v_key);
  return true;
end $$;

-- ---------- Locked accounts. A locked account cannot enter, spend, or use the AI. The owner cannot be locked out.
create table public.account_locks (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 200), locked_by uuid not null, created_at timestamptz not null default now()
);
alter table public.account_locks enable row level security;
revoke all on public.account_locks from public, anon, authenticated;
create or replace function private.user_has_access(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null and (
    exists (select 1 from public.city_admins a where a.user_id = p_user)
    or (not exists (select 1 from public.account_locks l where l.user_id = p_user) and (
      exists (select 1 from auth.users u join public.city_access t on t.email = lower(u.email) where u.id = p_user and u.email_confirmed_at is not null)
      or exists (select 1 from public.city_settings s where s.public_open and now() >= s.opens_at))))
$$;
create function public.my_lock() returns text language sql stable security definer set search_path = '' as
$$ select reason from public.account_locks where user_id = (select auth.uid()) $$;
create or replace function private.require_user() returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'Please sign in first' using errcode = '42501'; end if;
  if public.my_lock() is not null and not private.is_admin() then raise exception 'This account is locked' using errcode = '42501'; end if;
  if not private.user_has_access(v) then raise exception 'Venus City is not open yet' using errcode = '42501'; end if;
  return v;
end $$;

-- ---------- Locked buildings and closed roads
alter table public.buildings add column locked boolean not null default false;
grant select (locked) on public.buildings to authenticated;
create or replace view public.city_buildings with (security_invoker = true) as
  select b.id, b.district, b.price_credits, b.status, b.enterprise_id, coalesce(e.name, b.public_name) as display_name, b.locked
  from public.buildings b left join public.enterprises e on e.id = b.enterprise_id;
create function private.no_sale_when_locked() returns trigger language plpgsql set search_path = '' as $$
begin if old.locked and new.owner_id is distinct from old.owner_id and new.owner_id is not null then raise exception 'This building is locked'; end if; return new; end $$;
create trigger no_sale_when_locked before update on public.buildings for each row execute function private.no_sale_when_locked();

create table public.road_closures (
  road_id text primary key check (road_id ~ '^r[0-9]{1,5}$'), reason text not null default '' check (char_length(reason) <= 120), created_at timestamptz not null default now()
);
alter table public.road_closures enable row level security;
revoke all on public.road_closures from public, anon, authenticated;
grant select on public.road_closures to authenticated;
create policy "closures for visitors" on public.road_closures for select to authenticated using ((select private.has_access()));

-- The landmarks belong to the city's owner. They have no price, but the owner can lock them too.
create table public.landmark_locks (landmark_id text primary key check (landmark_id ~ '^[a-z-]{3,40}$'), created_at timestamptz not null default now());
alter table public.landmark_locks enable row level security;
revoke all on public.landmark_locks from public, anon, authenticated;
grant select on public.landmark_locks to authenticated;
create policy "locks for visitors" on public.landmark_locks for select to authenticated using ((select private.has_access()));

-- ---------- What the owner can do. Every action is written to admin_log.
create function private.note_admin(p_admin uuid, p_action text, p_target text, p_details jsonb) returns void language sql security definer set search_path = '' as
$$ insert into public.admin_log (admin_id, action, target, details) values (p_admin, p_action, p_target, p_details) $$;

create function public.admin_users(p_search text default '') returns table (id uuid, display_name text, email text, balance bigint, buildings bigint, unlimited boolean, lock_reason text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query select p.id, p.display_name::text, u.email::text, w.balance, (select count(*) from public.buildings b where b.owner_id = p.id), private.is_unlimited(p.id), l.reason, u.created_at
    from public.profiles p join auth.users u on u.id = p.id join public.wallets w on w.user_id = p.id left join public.account_locks l on l.user_id = p.id
    where coalesce(p_search, '') = '' or strpos(lower(p.display_name), lower(btrim(p_search))) > 0 or strpos(lower(u.email), lower(btrim(p_search))) > 0
    order by u.created_at desc limit 100;
end $$;
create function public.admin_grant_coins(p_user uuid, p_amount bigint, p_reason text, p_key uuid) returns bigint language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin(); v_reason text := btrim(coalesce(p_reason, '')); v_new bigint;
begin
  if p_amount is null or p_amount < 1 or p_amount > 10000000 then raise exception 'Grant between 1 and 10,000,000 coins' using errcode = '22023'; end if;
  if char_length(v_reason) not between 3 and 200 then raise exception 'Give a reason of 3 to 200 characters' using errcode = '22023'; end if;
  if p_key is null then raise exception 'Missing request key' using errcode = '22023'; end if;
  if private.is_unlimited(p_user) then raise exception 'This account is already unlimited'; end if;
  -- The balance changes as the ledger row goes in, so a repeated click must be caught before the insert.
  perform 1 from public.wallets where user_id = p_user for update; if not found then raise exception 'User not found'; end if;
  if not exists (select 1 from public.wallet_ledger where idempotency_key = 'grant:' || p_key) then
    insert into public.wallet_ledger (user_id, amount, kind, reference, idempotency_key, note) values (p_user, p_amount, 'grant', 'grant', 'grant:' || p_key, v_reason);
    perform private.note_admin(v, 'grant_coins', p_user::text, jsonb_build_object('amount', p_amount, 'reason', v_reason));
  end if;
  select balance into v_new from public.wallets where user_id = p_user; return v_new;
end $$;
create function public.admin_lock_account(p_user uuid, p_locked boolean, p_reason text default '') returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin();
begin
  if exists (select 1 from public.city_admins where user_id = p_user) then raise exception 'The city owner cannot be locked'; end if;
  if p_locked then insert into public.account_locks (user_id, reason, locked_by) values (p_user, btrim(p_reason), v) on conflict (user_id) do update set reason = excluded.reason, locked_by = excluded.locked_by;
  else delete from public.account_locks where user_id = p_user; end if;
  perform private.note_admin(v, case when p_locked then 'lock_account' else 'activate_account' end, p_user::text, jsonb_build_object('reason', p_reason));
end $$;
create function public.admin_lock_building(p_building text, p_locked boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin();
begin
  if p_building in ('venus-tower','teravex-labs','deon-industries','pruden-industries','tech-house','kito-exchange','artir-networks') then
    if p_locked then insert into public.landmark_locks (landmark_id) values (p_building) on conflict do nothing; else delete from public.landmark_locks where landmark_id = p_building; end if;
  else update public.buildings set locked = p_locked where id = p_building; if not found then raise exception 'Building not found'; end if; end if;
  perform private.note_admin(v, case when p_locked then 'lock_building' else 'unlock_building' end, p_building, '{}');
end $$;
create function public.admin_close_road(p_road text, p_closed boolean, p_reason text default '') returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin();
begin
  if p_closed then insert into public.road_closures (road_id, reason) values (p_road, btrim(coalesce(p_reason, ''))) on conflict (road_id) do update set reason = excluded.reason; else delete from public.road_closures where road_id = p_road; end if;
  perform private.note_admin(v, case when p_closed then 'close_road' else 'open_road' end, p_road, jsonb_build_object('reason', p_reason));
end $$;
create function public.admin_set_service(p_id text, p_price bigint, p_active boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin();
begin
  update public.city_services set price_credits = p_price, active = p_active where id = p_id; if not found then raise exception 'Service not found'; end if;
  perform private.note_admin(v, 'set_service', p_id, jsonb_build_object('price', p_price, 'active', p_active));
end $$;
-- Who owns each building, for the owner's map only.
create function public.admin_building_owners() returns table (id text, owner text) language plpgsql stable security definer set search_path = '' as $$
begin perform private.require_admin(); return query select b.id, p.display_name::text from public.buildings b join public.profiles p on p.id = b.owner_id; end $$;
create function public.admin_recent_actions() returns table (action text, target text, details jsonb, created_at timestamptz) language plpgsql stable security definer set search_path = '' as $$
begin perform private.require_admin(); return query select l.action, l.target, l.details, l.created_at from public.admin_log l order by l.id desc limit 100; end $$;

create or replace function public.my_city() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'is_admin', private.is_admin(), 'unlimited', private.is_unlimited(auth.uid()),
    'balance', coalesce((select balance from public.wallets where user_id = auth.uid()), 0),
    'buildings', coalesce((select jsonb_agg(id order by id) from public.buildings where owner_id = auth.uid()), '[]'),
    'enterprises', coalesce((select jsonb_agg(to_jsonb(e) - 'owner_id' order by e.created_at) from public.enterprises e where owner_id = auth.uid()), '[]'))
$$;
-- The owner can put any business in any building.
create or replace function public.attach_building(p_building text, p_enterprise uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); v_admin boolean := private.is_admin();
begin
  if p_enterprise is not null and not v_admin and not private.owns_enterprise(p_enterprise) then raise exception 'That is not your business' using errcode = '42501'; end if;
  update public.buildings set enterprise_id = p_enterprise where id = p_building and (owner_id = v_user or v_admin);
  if not found then raise exception 'You do not own this building' using errcode = '42501'; end if;
end $$;

revoke all on function private.is_unlimited(uuid), private.no_sale_when_locked(), private.note_admin(uuid,text,text,jsonb), public.my_lock(), public.admin_users(text), public.admin_grant_coins(uuid,bigint,text,uuid),
  public.admin_lock_account(uuid,boolean,text), public.admin_lock_building(text,boolean), public.admin_close_road(text,boolean,text), public.admin_set_service(text,bigint,boolean), public.admin_building_owners(), public.admin_recent_actions() from public, anon, authenticated;
grant execute on function public.my_lock(), public.admin_users(text), public.admin_grant_coins(uuid,bigint,text,uuid),
  public.admin_lock_account(uuid,boolean,text), public.admin_lock_building(text,boolean), public.admin_close_road(text,boolean,text), public.admin_set_service(text,bigint,boolean), public.admin_building_owners(), public.admin_recent_actions() to authenticated;

-- M-Pesa is the only way to pay.
alter table public.city_settings add constraint mpesa_only check (provider is null or provider in ('mpesa','test'));
alter table public.topups alter column provider set default 'mpesa';

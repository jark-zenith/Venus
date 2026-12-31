-- Offices for rent, and Deon Cub stages. Target project: Earth 3000 (tfymvstmvnchbmiyanzp) only.
-- The owner of a building rents its offices to other players for 30 days at a time. The rent moves from the tenant's wallet
-- to the owner's wallet through the same append-only ledger as every other payment. No coins are created.

alter table public.wallet_ledger drop constraint wallet_ledger_kind_check, drop constraint wallet_ledger_check;
alter table public.wallet_ledger add constraint wallet_ledger_kind_check check (kind in ('topup','building','service','travel','refund','grant','rent','rent_income')),
  add constraint wallet_ledger_check check ((kind in ('topup','refund','grant','rent_income')) = (amount > 0));
alter table public.purchases drop constraint purchases_kind_check;
alter table public.purchases add constraint purchases_kind_check check (kind in ('building','service','travel','rent'));

-- ---------- Rent asked by the owner. Null means the standard rent for the building's price.
alter table public.buildings add column office_rent bigint check (office_rent between 10 and 1000), add column letting boolean not null default true;
create function private.office_rent(b public.buildings) returns bigint language sql immutable set search_path = '' as
$$ select coalesce(b.office_rent, least(1000, greatest(50, round(b.price_credits / 250.0)))::bigint) $$;

create table public.office_lets (
  building_id text not null references public.buildings (id) on delete restrict,
  office text not null check (office ~ '^([1-9][0-9]?|100)-([1-9]|1[0-6])$'),
  tenant_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 40),
  rent_credits bigint not null, starts_at timestamptz not null default now(), ends_at timestamptz not null,
  primary key (building_id, office)
);
create index office_lets_tenant on public.office_lets (tenant_id);
-- Nobody reads or writes this table directly; tenants stay private apart from the name on their door.
alter table public.office_lets enable row level security;
revoke all on public.office_lets from public, anon, authenticated;

-- What a visitor sees on the doors of one building.
create function public.office_board(p_building text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); b public.buildings;
begin
  select * into b from public.buildings where id = p_building; if not found then raise exception 'Building not found'; end if;
  return jsonb_build_object('owned', b.owner_id is not null, 'mine', coalesce(b.owner_id = v_user, false), 'letting', b.owner_id is not null and b.letting and not b.locked, 'rent', private.office_rent(b),
    'offices', coalesce((select jsonb_agg(jsonb_build_object('office', o.office, 'name', o.name, 'ends_at', o.ends_at, 'mine', o.tenant_id = v_user) order by o.office)
      from public.office_lets o where o.building_id = b.id and o.ends_at > now()), '[]'));
end $$;

-- Rents an office for 30 days, or adds 30 days to an office you already rent.
create function public.rent_office(p_building text, p_office text, p_expected_rent bigint, p_name text, p_key uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); b public.buildings; o public.office_lets; v_rent bigint; v_name text; v_item text := p_building || '/' || p_office; v_end timestamptz;
begin
  if p_office is null or p_office !~ '^([1-9][0-9]?|100)-([1-9]|1[0-6])$' then raise exception 'Choose an office' using errcode = '22023'; end if;
  select * into b from public.buildings where id = p_building for update; if not found then raise exception 'Building not found'; end if;
  select * into o from public.office_lets where building_id = b.id and office = p_office for update;
  -- The same click sent twice pays once.
  if exists (select 1 from public.purchases where request_key = v_user || ':' || p_key and kind = 'rent' and item_id = v_item) then return o.ends_at; end if;
  if b.owner_id is null then raise exception 'This building has no owner yet, so its offices cannot be rented'; end if;
  if b.owner_id = v_user then raise exception 'This is your own building'; end if;
  if b.locked or not b.letting then raise exception 'The owner is not renting out offices here'; end if;
  if o.ends_at > now() and o.tenant_id <> v_user then raise exception 'This office is already rented'; end if;
  if o.ends_at > now() + interval '60 days' then raise exception 'You have already paid more than 60 days ahead'; end if;
  v_rent := private.office_rent(b); if v_rent is distinct from p_expected_rent then raise exception 'The rent has changed. Please check it and try again'; end if;
  -- Both wallets are locked in the same order every time, so two rents never wait for each other. This also makes one tenant's rents run one by one.
  perform 1 from public.wallets where user_id in (v_user, b.owner_id) order by user_id for update;
  if (select count(*) from public.office_lets where tenant_id = v_user and ends_at > now() and (building_id, office) <> (b.id, p_office)) >= 3 then raise exception 'You can rent up to 3 offices at a time'; end if;
  v_name := private.clean_name(p_name, 40); perform private.assert_name_allowed(v_name);
  perform private.spend(v_user, 'rent', v_item, v_rent, p_key);
  -- The unlimited pass moves no coins, so nothing is paid out for it: rent can never create coins.
  if not private.is_unlimited(v_user) then
    insert into public.wallet_ledger (user_id, amount, kind, reference, idempotency_key, note) values (b.owner_id, v_rent, 'rent_income', v_item, 'rent:' || v_user || ':' || p_key, 'Rent for office ' || p_office);
  end if;
  v_end := case when o.tenant_id = v_user and o.ends_at > now() then o.ends_at else now() end + interval '30 days';
  insert into public.office_lets (building_id, office, tenant_id, name, rent_credits, ends_at) values (b.id, p_office, v_user, v_name, v_rent, v_end)
    on conflict (building_id, office) do update set starts_at = case when o.tenant_id = v_user and o.ends_at > now() then o.starts_at else now() end, tenant_id = v_user, name = v_name, rent_credits = v_rent, ends_at = v_end;
  return v_end;
end $$;

-- The owner sets the rent for new lets. Offices already rented keep what was paid until they run out.
create function public.set_office_rent(p_building text, p_rent bigint, p_letting boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user();
begin
  if p_rent is null or p_rent not between 10 and 1000 then raise exception 'Set a rent between 10 and 1,000 coins' using errcode = '22023'; end if;
  update public.buildings set office_rent = p_rent, letting = coalesce(p_letting, true) where id = p_building and owner_id = v_user;
  if not found then raise exception 'You do not own this building' using errcode = '42501'; end if;
end $$;
create function public.my_offices() returns table (building_id text, office text, name text, rent_credits bigint, ends_at timestamptz) language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := private.require_user();
begin return query select o.building_id, o.office, o.name, o.rent_credits, o.ends_at from public.office_lets o where o.tenant_id = v_user and o.ends_at > now() order by o.ends_at; end $$;

create or replace function public.my_wallet() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('balance', coalesce((select balance from public.wallets where user_id = auth.uid()), 0),
    'topped_up', coalesce(sum(amount) filter (where kind = 'topup'), 0), 'granted', coalesce(sum(amount) filter (where kind = 'grant'), 0), 'refunded', coalesce(sum(amount) filter (where kind = 'refund'), 0),
    'rent_income', coalesce(sum(amount) filter (where kind = 'rent_income'), 0), 'spent', coalesce(-sum(amount) filter (where amount < 0), 0)) from public.wallet_ledger where user_id = auth.uid()
$$;

revoke all on function private.office_rent(public.buildings), public.office_board(text), public.rent_office(text,text,bigint,text,uuid), public.set_office_rent(text,bigint,boolean), public.my_offices() from public, anon, authenticated;
grant execute on function public.office_board(text), public.rent_office(text,text,bigint,text,uuid), public.set_office_rent(text,bigint,boolean), public.my_offices() to authenticated;

-- ---------- Cub stages as ride stops. Places come from src/city/stages.ts; a test keeps the two the same.
insert into public.travel_stops (id, name, x, z) values
('stage-13-47','14th Avenue and 28th Street',-607.9,507.1),
('stage-33-2','14th Street and 3rd Avenue',366.8,-753.7),
('stage-10-27','11th Avenue and 8th Street',-668.5,-549.6),
('stage-7-58','8th Avenue and 39th Street',340.6,639.5),
('stage-49-2','30th Street and 3rd Avenue',702.8,-53.6),
('stage-8-42','9th Avenue and 23rd Street',-78.4,-49.4),
('stage-31-14','12th Street and 15th Avenue',-1021.5,-101.9),
('stage-11-57','12th Avenue and 38th Street',-200.8,825.2),
('stage-32-6','13th Street and 7th Avenue',-88.7,-551.2),
('stage-48-5','29th Street and 6th Avenue',314.3,114.8),
('stage-39-12','20th Street and 13th Avenue',-674.0,104.1),
('stage-47-10','28th Street and 11th Avenue',-235.1,310.6),
('stage-32-8','13th Street and 9th Avenue',-379.2,-376.9),
('stage-32-11','13th Street and 12th Avenue',-714.2,-222.6);

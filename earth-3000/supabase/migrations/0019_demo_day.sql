-- Paid chat, fares as company revenue, the subway, Wealth Cards, adverts and the owner's switches.
-- Target project: Earth 3000 (tfymvstmvnchbmiyanzp) only. Every admin function checks private.require_admin() first and is logged.

-- ---------- New kinds of spending
alter table public.wallet_ledger drop constraint wallet_ledger_kind_check;
alter table public.wallet_ledger add constraint wallet_ledger_kind_check check (kind in ('topup','building','service','travel','refund','grant','rent','rent_income','subway','ai_chat'));
alter table public.purchases drop constraint purchases_kind_check;
alter table public.purchases add constraint purchases_kind_check check (kind in ('building','service','travel','rent','subway','ai_chat'));

-- ---------- Prices and switches the owner can change
alter table public.city_settings
  add column cabs_open boolean not null default true, add column cab_base integer not null default 50 check (cab_base between 1 and 100000), add column cab_per_100m integer not null default 10 check (cab_per_100m between 0 and 10000),
  add column subway_open boolean not null default true, add column subway_fare integer not null default 30 check (subway_fare between 1 and 100000);
alter table public.city_agents add column price_credits integer not null default 0 check (price_credits between 0 and 10000);
grant select (price_credits) on public.city_agents to authenticated;
update public.city_agents set price_credits = 2 where id = 'guide';

-- ---------- What each city company earns. Filled by the purchase itself, so a fare can never be missed.
create table public.company_revenue (
  id bigint generated always as identity primary key, company text not null check (company in ('deon-industries','venus-subway')),
  purchase_id text not null unique, rider_id uuid references public.profiles (id) on delete set null, trip text not null,
  credits bigint not null check (credits >= 0), covered boolean not null default false, created_at timestamptz not null default now()
);
create index company_revenue_day on public.company_revenue (company, created_at desc);
alter table public.company_revenue enable row level security;
revoke all on public.company_revenue from public, anon, authenticated;
create function private.book_fare() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.company_revenue (company, purchase_id, rider_id, trip, credits, covered, created_at)
  values (case new.kind when 'travel' then 'deon-industries' else 'venus-subway' end, new.id::text, new.user_id, new.item_id, new.credits, new.unlimited, new.created_at);
  return new;
end $$;
revoke all on function private.book_fare() from public, anon, authenticated;
create trigger book_fare after insert on public.purchases for each row when (new.kind in ('travel','subway')) execute function private.book_fare();
insert into public.company_revenue (company, purchase_id, rider_id, trip, credits, covered, created_at)
  select 'deon-industries', id::text, user_id, item_id, credits, unlimited, created_at from public.purchases where kind = 'travel';

create function public.admin_revenue() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare d timestamptz := date_trunc('day', now() at time zone 'Africa/Nairobi') at time zone 'Africa/Nairobi';
begin
  perform private.require_admin();
  return jsonb_build_object(
    'totals', coalesce((select jsonb_agg(x order by x.company) from (select company, count(*) trips, coalesce(sum(credits) filter (where not covered), 0) credits, coalesce(sum(credits) filter (where not covered and created_at >= d), 0) today, count(*) filter (where covered) covered from public.company_revenue group by company) x), '[]'),
    'fares', coalesce((select jsonb_agg(x) from (select r.id, r.company, r.trip, r.credits, r.covered, r.created_at, p.display_name as rider from public.company_revenue r left join public.profiles p on p.id = r.rider_id order by r.id desc limit 100) x), '[]'));
end $$;

-- ---------- Cab fares
create or replace function public.deon_cub_fare(p_from text, p_to text) returns bigint language sql stable security definer set search_path = '' as $$
  select s.cab_base + s.cab_per_100m * ceil(sqrt(power(a.x - b.x, 2) + power(a.z - b.z, 2)) / 100)::bigint
  from public.city_settings s, public.travel_stops a, public.travel_stops b where a.id = p_from and b.id = p_to and a.id <> b.id
$$;
drop function public.ride_deon_cub(text, text, uuid);
create function public.ride_deon_cub(p_from text, p_to text, p_key uuid, p_expected bigint default null) returns bigint language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); v_fare bigint := public.deon_cub_fare(p_from, p_to); v_trip text := p_from || '>' || p_to;
begin
  if v_fare is null then raise exception 'Choose two different stops'; end if;
  if exists (select 1 from public.purchases where request_key = v_user || ':' || p_key and kind = 'travel' and item_id = v_trip) then return v_fare; end if; -- the same click again
  if not (select cabs_open from public.city_settings) then raise exception 'Deon Cubs are not running right now'; end if;
  if p_expected is not null and p_expected <> v_fare then raise exception 'The fare has changed. Please check it and try again'; end if;
  perform private.spend(v_user, 'travel', v_trip, v_fare, p_key);
  return v_fare;
end $$;

-- ---------- Subway. Places come from src/city/subway.ts; a test keeps the two the same.
create table public.subway_stations (id text primary key, name text not null, x numeric not null, z numeric not null, sort smallint not null unique);
insert into public.subway_stations (id, name, x, z, sort) values
('tech-house','Tech House',-276,17,0),('pruden-industries','Pruden Industries',-476,-533,1),('artir-networks','ATIR Network',264,-207,2),('deon-industries','Deon Industries',191,1068.8,3),
('teravex-labs','Teravex Labs',-36,649,4),('venus-tower','Venus Tower',-621.5,659,5),('kito-exchange','Kito Exchange',-476,507,6),('venus-cinema','Venus Cinema',-714.6,398.4,7);
alter table public.subway_stations enable row level security;
revoke all on public.subway_stations from public, anon, authenticated;
grant select on public.subway_stations to anon, authenticated;
create policy "stations are public" on public.subway_stations for select to anon, authenticated using (true);
create function public.buy_subway_ticket(p_from text, p_to text, p_expected bigint, p_key uuid) returns bigint language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); s public.city_settings; v_trip text := p_from || '>' || p_to;
begin
  if p_from = p_to or (select count(*) from public.subway_stations where id in (p_from, p_to)) <> 2 then raise exception 'Choose two different stations'; end if;
  select * into s from public.city_settings;
  if exists (select 1 from public.purchases where request_key = v_user || ':' || p_key and kind = 'subway' and item_id = v_trip) then return s.subway_fare; end if;
  if not s.subway_open then raise exception 'The subway is not running right now'; end if;
  if p_expected is distinct from s.subway_fare::bigint then raise exception 'The fare has changed. Please check it and try again'; end if;
  perform private.spend(v_user, 'subway', v_trip, s.subway_fare, p_key);
  return s.subway_fare;
end $$;
create function public.admin_set_transport(p_cabs_open boolean, p_cab_base int, p_cab_per_100m int, p_subway_open boolean, p_subway_fare int) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin();
begin
  update public.city_settings set cabs_open = p_cabs_open, cab_base = p_cab_base, cab_per_100m = p_cab_per_100m, subway_open = p_subway_open, subway_fare = p_subway_fare where id;
  perform private.note_admin(v, 'set_transport', 'city', jsonb_build_object('cabs_open', p_cabs_open, 'cab_base', p_cab_base, 'cab_per_100m', p_cab_per_100m, 'subway_open', p_subway_open, 'subway_fare', p_subway_fare));
end $$;

-- ---------- Paid chat. The function asks first whether the User can pay, and takes the coins only once there is a reply.
create function public.chat_price(p_user uuid, p_agent text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('price', a.price_credits, 'can_pay', private.is_unlimited(p_user) or a.price_credits = 0 or coalesce((select balance from public.wallets where user_id = p_user), 0) >= a.price_credits) from public.city_agents a where a.id = p_agent
$$;
create function public.charge_chat(p_user uuid, p_agent text, p_price bigint, p_key uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_price < 0 then raise exception 'Bad price'; end if;
  if p_price > 0 then perform private.spend(p_user, 'ai_chat', p_agent, p_price, p_key); end if;
  return jsonb_build_object('spent', case when private.is_unlimited(p_user) then 0 else p_price end, 'balance', (select balance from public.wallets where user_id = p_user));
end $$;
create function public.admin_agents() returns table (id text, name text, role text, active boolean, price_credits integer, voice_ready boolean) language plpgsql stable security definer set search_path = '' as $$
begin perform private.require_admin(); return query select a.id, a.name, a.role, a.active, a.price_credits, a.voice_ready from public.city_agents a order by a.sort; end $$;
create function public.admin_set_agent(p_id text, p_active boolean, p_price int) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin();
begin
  update public.city_agents set active = p_active, price_credits = p_price where id = p_id; if not found then raise exception 'Host not found'; end if;
  perform private.note_admin(v, 'set_agent', p_id, jsonb_build_object('active', p_active, 'price', p_price));
end $$;

-- ---------- Wealth Card. The level comes only from delivered jobs that a client has confirmed, never from coins.
create table public.wealth_cards (user_id uuid primary key references public.profiles (id) on delete cascade, colour text not null default 'navy' check (colour in ('navy','sky','teal','green','lime','gold','orange','red','rose','purple','silver','black')));
create table public.delivered_jobs (
  id bigint generated always as identity primary key, user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 3 and 100), client text not null check (char_length(client) between 2 and 80), confirmed_at timestamptz not null default now(), recorded_by uuid references public.profiles (id) on delete set null
);
create index delivered_jobs_user on public.delivered_jobs (user_id, confirmed_at desc);
alter table public.wealth_cards enable row level security; alter table public.delivered_jobs enable row level security;
revoke all on public.wealth_cards, public.delivered_jobs from public, anon, authenticated;
create function public.my_wealth_card() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('colour', coalesce((select colour from public.wealth_cards where user_id = auth.uid()), 'navy'), 'jobs', (select count(*) from public.delivered_jobs where user_id = auth.uid()),
    'recent', coalesce((select jsonb_agg(x) from (select title, client, confirmed_at from public.delivered_jobs where user_id = auth.uid() order by confirmed_at desc limit 10) x), '[]'))
$$;
create function public.set_card_colour(p_colour text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_user(); begin insert into public.wealth_cards (user_id, colour) values (v, p_colour) on conflict (user_id) do update set colour = excluded.colour; end $$;
create function public.admin_record_job(p_user uuid, p_title text, p_client text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin();
begin
  insert into public.delivered_jobs (user_id, title, client, recorded_by) values (p_user, btrim(p_title), btrim(p_client), v);
  perform private.note_admin(v, 'record_job', p_user::text, jsonb_build_object('title', btrim(p_title), 'client', btrim(p_client)));
end $$;

-- ---------- Adverts. The owner uploads a video, says whose it is and that they may show it, then approves it. Nothing shows before that.
create table public.city_ads (
  id uuid primary key default gen_random_uuid(), title text not null check (char_length(title) between 2 and 80), business text not null check (char_length(business) between 2 and 80),
  permission text not null check (char_length(permission) between 3 and 200), path text not null unique check (path ~ '^[a-z0-9-]{8,60}\.(mp4|webm)$'),
  status text not null default 'waiting' check (status in ('waiting','approved','off')), created_at timestamptz not null default now(), approved_at timestamptz
);
alter table public.city_ads enable row level security;
revoke all on public.city_ads from public, anon, authenticated;
grant select (id, title, business, path, status, created_at) on public.city_ads to anon, authenticated;
create policy "approved adverts are public" on public.city_ads for select to anon, authenticated using (status = 'approved');
create function public.admin_ads() returns setof public.city_ads language plpgsql stable security definer set search_path = '' as $$ begin perform private.require_admin(); return query select * from public.city_ads order by created_at desc limit 200; end $$;
create function public.admin_add_ad(p_title text, p_business text, p_permission text, p_path text) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin(); r uuid;
begin
  insert into public.city_ads (title, business, permission, path) values (btrim(p_title), btrim(p_business), btrim(p_permission), p_path) returning id into r;
  perform private.note_admin(v, 'add_ad', r::text, jsonb_build_object('title', btrim(p_title), 'business', btrim(p_business), 'permission', btrim(p_permission))); return r;
end $$;
create function public.admin_set_ad(p_id uuid, p_status text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin(); t text;
begin
  if p_status is null or p_status not in ('approved','off') then raise exception 'Choose approved or off' using errcode = '22023'; end if;
  update public.city_ads set status = p_status, approved_at = case when p_status = 'approved' then now() else approved_at end where id = p_id returning title into t; if t is null then raise exception 'Advert not found'; end if;
  perform private.note_admin(v, 'set_ad', p_id::text, jsonb_build_object('title', t, 'status', p_status));
end $$;
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('ads', 'ads', true, 31457280, array['video/mp4','video/webm']) on conflict (id) do nothing;
    execute $p$create policy "city adverts: owner reads" on storage.objects for select to authenticated using (bucket_id = 'ads' and (select private.is_admin()))$p$;
    execute $p$create policy "city adverts: owner adds" on storage.objects for insert to authenticated with check (bucket_id = 'ads' and (select private.is_admin()))$p$;
    execute $p$create policy "city adverts: owner removes" on storage.objects for delete to authenticated using (bucket_id = 'ads' and (select private.is_admin()))$p$;
  end if;
end $$;

-- ---------- Words the owner can edit, such as what Jasvo AI is
create table public.city_content (key text primary key check (key in ('jasvo')), body text not null check (char_length(body) between 10 and 1500), link text check (link is null or (link ~ '^https://' and char_length(link) <= 300)), updated_at timestamptz not null default now());
insert into public.city_content (key, body) values ('jasvo', 'Jasvo AI is the first AI release from Teravex Labs, the AI research center of Venus City.');
alter table public.city_content enable row level security;
revoke all on public.city_content from public, anon, authenticated;
grant select on public.city_content to anon, authenticated;
create policy "content is public" on public.city_content for select to anon, authenticated using (true);
create function public.admin_set_content(p_key text, p_body text, p_link text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin();
begin
  update public.city_content set body = btrim(p_body), link = nullif(btrim(coalesce(p_link, '')), ''), updated_at = now() where key = p_key; if not found then raise exception 'Not found'; end if;
  perform private.note_admin(v, 'set_content', p_key, jsonb_build_object('text', btrim(p_body)));
end $$;
update public.city_agents set role = 'Guide at Teravex Labs, the AI research center', persona = persona || ' Teravex Labs presents Jasvo AI, its first AI release. What is known about Jasvo is in the city facts under jasvo; if someone asks for more than that says, tell them more will be announced, and never guess.' where id = 'teravex-labs';

revoke all on function public.admin_revenue(), public.ride_deon_cub(text,text,uuid,bigint), public.buy_subway_ticket(text,text,bigint,uuid), public.admin_set_transport(boolean,int,int,boolean,int), public.chat_price(uuid,text), public.charge_chat(uuid,text,bigint,uuid), public.admin_agents(), public.admin_set_agent(text,boolean,int),
  public.my_wealth_card(), public.set_card_colour(text), public.admin_record_job(uuid,text,text), public.admin_ads(), public.admin_add_ad(text,text,text,text), public.admin_set_ad(uuid,text), public.admin_set_content(text,text,text) from public, anon, authenticated;
grant execute on function public.chat_price(uuid,text), public.charge_chat(uuid,text,bigint,uuid) to service_role;
grant execute on function public.admin_revenue(), public.ride_deon_cub(text,text,uuid,bigint), public.buy_subway_ticket(text,text,bigint,uuid), public.admin_set_transport(boolean,int,int,boolean,int), public.admin_agents(), public.admin_set_agent(text,boolean,int),
  public.my_wealth_card(), public.set_card_colour(text), public.admin_record_job(uuid,text,text), public.admin_ads(), public.admin_add_ad(text,text,text,text), public.admin_set_ad(uuid,text), public.admin_set_content(text,text,text) to authenticated;

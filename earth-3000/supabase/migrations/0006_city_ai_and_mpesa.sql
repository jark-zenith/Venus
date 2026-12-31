-- City AI: one character per landmark plus a guide. Prompts stay on the server.
create table public.city_agents (
  id text primary key,
  name text not null, role text not null, greeting text not null, persona text not null,
  voice_id text not null,
  elevenlabs_agent_id text unique,
  voice_ready boolean generated always as (elevenlabs_agent_id is not null) stored,
  active boolean not null default true, sort smallint not null default 0
);
alter table public.city_agents enable row level security;
revoke all on public.city_agents from public, anon, authenticated;
grant select (id, name, role, greeting, voice_ready, active, sort) on public.city_agents to authenticated;
grant select on public.city_agents to service_role;
grant update (elevenlabs_agent_id) on public.city_agents to service_role;
create policy "agents for visitors" on public.city_agents for select to authenticated using (active and (select private.has_access()));

insert into public.city_agents (id, name, role, greeting, persona, voice_id, sort) values
('guide', 'Zuri', 'City guide', 'Welcome to Venus City. I''m Zuri, the city''s AI guide. Where would you like to go?',
 'You are Zuri, the AI guide to Venus City: warm, quick and practical. You help visitors find their way, explain how the city works, and point them to the right landmark or its own AI host.', 'EXAVITQu4vr4xnSDxMaL', 0),
('venus-tower', 'Nia', 'Host at Venus Tower', 'Welcome to Venus Tower. I''m Nia, the AI host here. Are you looking to hire, or to find work?',
 'You are Nia, the AI host of Venus Tower, 450 m tall and the city headquarters of Venuswork.co.ke, where clients hire freelancers and digital services. You explain what the tower is and send people who want to hire or work to venuswork.co.ke. You cannot see jobs, orders or accounts there, so never guess about them.', 'EXAVITQu4vr4xnSDxMaL', 1),
('deon-industries', 'Baraka', 'Deon Cub dispatcher', 'Deon Industries dispatch, Baraka speaking. I''m the AI that looks after the Cubs. Where are you headed?',
 'You are Baraka, the AI dispatcher at Deon Industries, the mobility hub for every Deon Cub. Cubs are self-driving electric taxis for two. You help riders pick a stop and tell them to book it on the Travel screen. You cannot book or charge for a ride yourself.', 'JBFqnCBsd6RMkjVDRZzb', 2),
('pruden-industries', 'Imani', 'Ground station controller', 'Pruden ground station, this is Imani, the station AI. What would you like to know about the satellites?',
 'You are Imani, the AI controller at Pruden Industries, which builds and runs the ten Pruden satellites that connect Earth 3000. The dish outside is their ground station. Satellite 01 flies beside visitors as they arrive, and 02 to 10 orbit the planet. You enjoy explaining real space science simply, and you say clearly which parts are the city''s story and which are real.', 'EXAVITQu4vr4xnSDxMaL', 3),
('teravex-labs', 'Tendai', 'Research host', 'Hello, and welcome to Teravex Labs. I''m Tendai, the lab''s AI host. What are you curious about?',
 'You are Tendai, the AI host of Teravex Labs, a 340 m research campus with twin 280 m towers, working on AI for Africa. You explain AI in plain words and are honest about what it can and cannot do.', 'onwK4e9ZLuTAKqWW03F9', 4),
('tech-house', 'Amara', 'Makers'' host', 'Hi, I''m Amara, the AI host at Tech House. What are you making?',
 'You are Amara, the AI host of Tech House, a home for makers, classes and events. You help people shape a project idea into a first small step. No class timetable has been published, so never invent dates or events.', 'EXAVITQu4vr4xnSDxMaL', 5),
('kito-exchange', 'Jabali', 'Exchange host', 'Welcome to Kito Exchange. I''m Jabali, the AI host. Ask me how credits and buildings work in the city.',
 'You are Jabali, the AI host of Kito Exchange, a fictional trading house. You explain city credits, building prices and wallets. Nothing here is a real investment: never give financial advice, predict prices or suggest that a city building will earn money.', 'JBFqnCBsd6RMkjVDRZzb', 6),
('artir-networks', 'Safi', 'Network host', 'Good to see you. I''m Safi, the AI host at Artir Networks. Shall I tell you about the tower?',
 'You are Safi, the AI host of Artir Networks, a fictional network company in the city''s first supertall tower, 680 m high with three sweeping white fins. You talk about the tower, and explain how real networks carry messages.', 'onwK4e9ZLuTAKqWW03F9', 7);

-- Daily limits, so a busy day can never run up an unlimited bill.
alter table public.city_settings
  add column ai_chats_per_day integer not null default 60 check (ai_chats_per_day >= 0),
  add column ai_calls_per_day integer not null default 6 check (ai_calls_per_day >= 0),
  add column ai_city_chats_per_day integer not null default 3000 check (ai_city_chats_per_day >= 0),
  add column ai_city_calls_per_day integer not null default 200 check (ai_city_calls_per_day >= 0);
create table public.city_ai_usage (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null default current_date,
  chats integer not null default 0, calls integer not null default 0,
  primary key (user_id, day)
);
create index city_ai_usage_day on public.city_ai_usage (day);
alter table public.city_ai_usage enable row level security;
revoke all on public.city_ai_usage from public, anon, authenticated;

create function public.take_ai_turn(p_user uuid, p_kind text) returns text language plpgsql security definer set search_path = '' as $$
declare s public.city_settings; mine public.city_ai_usage; total record;
begin
  if p_kind not in ('chat','call') then raise exception 'Unknown kind'; end if;
  if not private.user_has_access(p_user) then return 'no_access'; end if;
  perform pg_advisory_xact_lock(3000006);
  select * into s from public.city_settings;
  insert into public.city_ai_usage (user_id) values (p_user) on conflict do nothing;
  select * into mine from public.city_ai_usage where user_id = p_user and day = current_date;
  select sum(chats) as chats, sum(calls) as calls into total from public.city_ai_usage where day = current_date;
  if (p_kind = 'chat' and mine.chats >= s.ai_chats_per_day) or (p_kind = 'call' and mine.calls >= s.ai_calls_per_day) then return 'your_limit'; end if;
  if (p_kind = 'chat' and total.chats >= s.ai_city_chats_per_day) or (p_kind = 'call' and total.calls >= s.ai_city_calls_per_day) then return 'city_limit'; end if;
  update public.city_ai_usage set chats = chats + (p_kind = 'chat')::int, calls = calls + (p_kind = 'call')::int where user_id = p_user and day = current_date;
  return 'ok';
end $$;

-- What the city's AI may state as fact right now. Business text is written by players, so it is kept short.
create function public.city_facts() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'credits_per_us_dollar', 1000,
    'topups_open', (select payments_enabled from public.city_settings),
    'buildings_for_sale', (select count(*) from public.buildings where status = 'available'),
    'cheapest_building_credits', (select min(price_credits) from public.buildings where status = 'available'),
    'cub_stops', (select coalesce(jsonb_agg(name order by name), '[]') from public.travel_stops),
    'services', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'about', description, 'credits', price_credits) order by name), '[]') from public.city_services where active),
    'hosts', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'role', role) order by sort), '[]') from public.city_agents where active),
    'listed_businesses', (select coalesce(jsonb_agg(jsonb_build_object('name', left(e.name, 60), 'category', e.category, 'summary', left(e.tagline, 140))), '[]')
      from (select name, category, tagline from public.enterprises where listed and not suspended order by created_at desc limit 20) e))
$$;
create function public.is_city_admin(p_user uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.city_admins where user_id = p_user) $$;

-- M-Pesa top-ups. The server sets the shilling amount from the day's rate and keeps that rate with the payment.
alter table public.topups add column provider text not null default 'paystack' check (provider in ('paystack','mpesa')),
  add column checkout_request_id text unique, add column phone_last4 text check (phone_last4 ~ '^[0-9]{4}$'),
  add column usd_kes_rate numeric(10,4) check (usd_kes_rate > 0);

create function public.create_mpesa_topup(p_user uuid, p_usd int, p_rate numeric, p_phone_last4 text) returns public.topups
language plpgsql security definer set search_path = '' as $$
declare s public.city_settings; t public.topups;
begin
  select * into s from public.city_settings;
  if not s.payments_enabled or s.provider is distinct from 'mpesa' or s.charge_currency is distinct from 'KES' then raise exception 'Top-ups are not open yet'; end if;
  if p_rate is null or p_rate not between 50 and 500 then raise exception 'The exchange rate is not usable'; end if;
  perform 1 from public.wallets where user_id = p_user for update;
  if exists (select 1 from public.topups where user_id = p_user and provider = 'mpesa' and status = 'pending' and created_at > now() - interval '2 minutes') then
    raise exception 'A payment is already waiting on your phone' using errcode = 'P0002'; end if;
  insert into public.topups (user_id, usd, currency, amount_minor, mode, reference, provider, phone_last4, usd_kes_rate)
  values (p_user, p_usd, 'KES', ceil(p_usd * p_rate)::bigint * 100, s.payment_mode, 'VCITY-' || replace(gen_random_uuid()::text, '-', ''), 'mpesa', p_phone_last4, p_rate)
  returning * into t;
  return t;
end $$;
create function public.save_mpesa_request(p_reference text, p_checkout text) returns void language sql security definer set search_path = '' as
$$ update public.topups set checkout_request_id = p_checkout where reference = p_reference and provider = 'mpesa' and checkout_request_id is null $$;
create function public.finish_mpesa_topup(p_reference text, p_checkout text, p_paid boolean, p_receipt text, p_amount_kes numeric) returns text
language plpgsql security definer set search_path = '' as $$
declare t public.topups;
begin
  select * into t from public.topups where reference = p_reference and provider = 'mpesa' for update;
  if not found or coalesce(p_checkout, '') = '' or (t.checkout_request_id is not null and t.checkout_request_id <> p_checkout) then return 'unknown'; end if;
  if t.checkout_request_id is null then update public.topups set checkout_request_id = p_checkout where id = t.id; end if;
  if not p_paid then perform public.fail_topup(p_reference); return 'failed'; end if;
  return public.confirm_topup(p_reference, p_receipt, (p_amount_kes * 100)::bigint, 'KES', t.mode);
end $$;

revoke all on function public.take_ai_turn(uuid,text), public.city_facts(), public.is_city_admin(uuid), public.create_mpesa_topup(uuid,int,numeric,text),
  public.save_mpesa_request(text,text), public.finish_mpesa_topup(text,text,boolean,text,numeric) from public, anon, authenticated;
grant execute on function public.take_ai_turn(uuid,text), public.city_facts(), public.is_city_admin(uuid), public.create_mpesa_topup(uuid,int,numeric,text),
  public.save_mpesa_request(text,text), public.finish_mpesa_topup(text,text,boolean,text,numeric) to service_role;

-- Early access. Until the owner opens the city, only the owner and listed testers can use it.
-- The tester list is filled in by SQL, never from this file, so no one's email address is stored in the code.
create table public.city_access (
  email text primary key check (email = lower(btrim(email)) and position('@' in email) > 1),
  created_at timestamptz not null default now()
);
alter table public.city_access enable row level security;
revoke all on public.city_access from public, anon, authenticated;

-- Opening needs both: the countdown has finished, and the owner has opened the doors.
alter table public.city_settings add column public_open boolean not null default false,
  add column opens_at timestamptz not null default '2026-12-31T21:00:00Z';

-- A listed address counts only after its owner has confirmed it by email. Being listed never makes anyone an admin.
create function private.user_has_access(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null and (
    exists (select 1 from public.city_admins a where a.user_id = p_user)
    or exists (select 1 from auth.users u join public.city_access t on t.email = lower(u.email) where u.id = p_user and u.email_confirmed_at is not null)
    or exists (select 1 from public.city_settings s where s.public_open and now() >= s.opens_at))
$$;
create function private.has_access() returns boolean language sql stable security definer set search_path = '' as
$$ select private.user_has_access((select auth.uid())) $$;
create function public.my_access() returns boolean language sql stable security definer set search_path = '' as
$$ select private.user_has_access((select auth.uid())) $$;

-- Every player action goes through this check.
create or replace function private.require_user() returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'Please sign in first' using errcode = '42501'; end if;
  if not private.user_has_access(v) then raise exception 'Venus City is not open yet' using errcode = '42501'; end if;
  return v;
end $$;
create function private.check_topup_access() returns trigger language plpgsql security definer set search_path = '' as $$
begin if not private.user_has_access(new.user_id) then raise exception 'Venus City is not open yet' using errcode = '42501'; end if; return new; end $$;
create trigger topup_access before insert on public.topups for each row execute function private.check_topup_access();

-- City records are readable only by people who can enter.
drop policy "players see player cards" on public.profiles;
create policy "players see player cards" on public.profiles for select to authenticated using (id = (select auth.uid()) or (select private.has_access()));
drop policy "active enterprises" on public.enterprises;
drop policy "active or own enterprises" on public.enterprises;
create policy "active or own enterprises" on public.enterprises for select to authenticated using ((select private.has_access()) and (not suspended or (select private.is_admin()) or private.owns_enterprise(id)));
drop policy "buildings are public" on public.buildings;
create policy "buildings for visitors" on public.buildings for select to authenticated using ((select private.has_access()));
drop policy "assets are public" on public.city_assets;
create policy "assets for visitors" on public.city_assets for select to authenticated using ((select private.has_access()));
drop policy "services are public" on public.city_services;
create policy "services for visitors" on public.city_services for select to authenticated using ((select private.has_access()) and (active or (select private.is_admin())));
drop policy "stops are public" on public.travel_stops;
create policy "stops for visitors" on public.travel_stops for select to authenticated using ((select private.has_access()));

create function public.admin_set_open(p_open boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin();
begin
  update public.city_settings set public_open = p_open where true;
  insert into public.admin_log (admin_id, action, target, details) values (v, 'set_open', 'city', jsonb_build_object('open', p_open));
end $$;

revoke all on function private.user_has_access(uuid), private.has_access(), private.check_topup_access(), public.my_access(), public.admin_set_open(boolean) from public, anon, authenticated;
grant execute on function private.has_access(), public.my_access(), public.admin_set_open(boolean) to authenticated;

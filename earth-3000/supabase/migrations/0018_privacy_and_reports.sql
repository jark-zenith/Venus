-- What other Users may see of a profile, and a way to report something. Target project: Earth 3000 (tfymvstmvnchbmiyanzp) only.
-- The city does not know anyone's age, so everyone gets the setting that suits under-18s: hidden until they choose to show it.
alter table public.profiles alter column public_profile set default false,
  add column shown text[] not null default '{}' check (shown <@ array['picture','about','country','buildings','businesses']);
-- Whole rows are now for their owner and the city's admin only. Everyone else gets profile_card, which leaves out what is switched off.
drop policy "players see player cards" on public.profiles;
create policy "players see their own card" on public.profiles for select to authenticated using (id = (select auth.uid()) or (select private.is_admin()));

create function public.set_profile_shown(p_public boolean, p_shown text[]) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_user();
begin
  if not coalesce(p_shown, '{}') <@ array['picture','about','country','buildings','businesses'] then raise exception 'Unknown profile setting' using errcode = '22023'; end if;
  update public.profiles set public_profile = coalesce(p_public, false), shown = coalesce(p_shown, '{}') where id = v;
end $$;
-- The card another User would see. The owner of the profile can always look at it, to check.
create function public.profile_card(p_user uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('id', p.id, 'display_name', p.display_name, 'username', p.username, 'public', p.public_profile,
    'avatar_path', case when 'picture' = any (p.shown) then p.avatar_path end, 'bio', case when 'about' = any (p.shown) then nullif(p.bio, '') end, 'country', case when 'country' = any (p.shown) then p.country end,
    'buildings', case when 'buildings' = any (p.shown) then (select count(*) from public.buildings where owner_id = p.id) end,
    'businesses', case when 'businesses' = any (p.shown) then (select jsonb_agg(e.name order by e.name) from public.enterprises e where e.owner_id = p.id and e.listed and not e.suspended) end))
  from public.profiles p where p.id = p_user and (p.id = (select auth.uid()) or ((select private.has_access()) and p.public_profile and not exists (select 1 from public.account_locks l where l.user_id = p.id)))
$$;
create or replace function public.my_profile() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'bio', p.bio, 'country', p.country, 'avatar_path', p.avatar_path, 'public_profile', p.public_profile, 'shown', to_jsonb(p.shown),
    'created_at', p.created_at, 'preferences', x.preferences,
    'status', case when exists (select 1 from public.account_locks l where l.user_id = p.id) then 'Locked' when private.is_unlimited(p.id) then 'City owner' else 'Active' end,
    'stats', jsonb_build_object('buildings', (select count(*) from public.buildings where owner_id = p.id), 'businesses', (select count(*) from public.enterprises where owner_id = p.id),
      'rides', (select count(*) from public.purchases where user_id = p.id and kind = 'travel'), 'purchases', (select count(*) from public.purchases where user_id = p.id)))
  from public.profiles p join public.profile_private x on x.user_id = p.id where p.id = auth.uid()
$$;
-- A picture can be opened only by its owner, or when its owner shows it.
create function private.picture_shown(p_folder text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id::text = p_folder and public_profile and 'picture' = any (shown))
$$;
do $$ begin
  if to_regclass('storage.buckets') is not null then
    execute 'drop policy if exists "city pictures: visitors read" on storage.objects';
    execute $p$create policy "city pictures: visitors read" on storage.objects for select to authenticated using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = (select auth.uid())::text or ((select private.has_access()) and private.picture_shown((storage.foldername(name))[1]))))$p$;
  end if;
end $$;

-- ---------- Reports
create table public.reports (
  id bigint generated always as identity primary key,
  reporter_id uuid references public.profiles (id) on delete set null,
  kind text not null check (kind in ('business','building','office','profile','host')),
  target text not null check (char_length(target) between 1 and 120),
  reason text not null check (reason in ('child_safety','harm','name','scam','other')),
  details text not null default '' check (char_length(details) <= 500),
  created_at timestamptz not null default now(), closed_at timestamptz, outcome text check (char_length(outcome) <= 200)
);
create index reports_open on public.reports (created_at) where closed_at is null;
create unique index reports_once on public.reports (reporter_id, kind, target) where closed_at is null;
alter table public.reports enable row level security;
revoke all on public.reports from public, anon, authenticated;

create function public.send_report(p_kind text, p_target text, p_reason text, p_details text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_user(); t text := btrim(coalesce(p_target, '')); known boolean;
begin
  perform 1 from public.profiles where id = v for update; -- one at a time, so the daily limit holds
  if (select count(*) from public.reports where reporter_id = v and created_at > now() - interval '1 day') >= 20 then raise exception 'You have sent many reports today. Try again tomorrow' using errcode = '54000'; end if;
  known := case p_kind when 'business' then exists (select 1 from public.enterprises where id::text = t) when 'building' then exists (select 1 from public.buildings where id = t)
    when 'office' then exists (select 1 from public.office_lets where building_id || '/' || office = t and ends_at > now()) when 'profile' then exists (select 1 from public.profiles where id::text = t)
    when 'host' then exists (select 1 from public.city_agents where id = t) else false end;
  if not known then raise exception 'That could not be found' using errcode = '22023'; end if;
  if p_reason is null or p_reason not in ('child_safety','harm','name','scam','other') then raise exception 'Choose a reason' using errcode = '22023'; end if;
  if char_length(coalesce(p_details, '')) > 500 then raise exception 'Use up to 500 characters' using errcode = '22023'; end if;
  insert into public.reports (reporter_id, kind, target, reason, details) values (v, p_kind, t, p_reason, btrim(coalesce(p_details, '')));
exception when unique_violation then raise exception 'You have already reported this. We are looking at it' using errcode = '23505';
end $$;
-- Child safety first, then the oldest.
create function public.admin_reports() returns table (id bigint, kind text, target text, label text, reason text, details text, reporter text, created_at timestamptz) language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query select r.id, r.kind, r.target, (case r.kind when 'business' then (select e.name from public.enterprises e where e.id::text = r.target)
      when 'building' then (select coalesce(e.name, b.public_name) from public.buildings b left join public.enterprises e on e.id = b.enterprise_id where b.id = r.target)
      when 'office' then (select o.name from public.office_lets o where o.building_id || '/' || o.office = r.target order by o.ends_at desc limit 1)
      when 'profile' then (select p.display_name from public.profiles p where p.id::text = r.target) else (select a.name from public.city_agents a where a.id = r.target) end)::text,
    r.reason, r.details, q.display_name::text, r.created_at
  from public.reports r left join public.profiles q on q.id = r.reporter_id where r.closed_at is null order by (r.reason = 'child_safety') desc, r.created_at limit 200;
end $$;
create function public.admin_close_report(p_id bigint, p_outcome text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin(); o text := btrim(coalesce(p_outcome, '')); t text;
begin
  if char_length(o) not between 3 and 200 then raise exception 'Say what you did, in 3 to 200 characters' using errcode = '22023'; end if;
  update public.reports r set closed_at = now(), outcome = o where r.id = p_id and r.closed_at is null returning r.kind || '/' || r.target into t; if not found then raise exception 'That report is already closed'; end if;
  perform private.note_admin(v, 'close_report', t, jsonb_build_object('outcome', o));
end $$;

revoke all on function public.set_profile_shown(boolean,text[]), public.profile_card(uuid), private.picture_shown(text), public.send_report(text,text,text,text), public.admin_reports(), public.admin_close_report(bigint,text) from public, anon, authenticated;
grant execute on function public.set_profile_shown(boolean,text[]), public.profile_card(uuid), private.picture_shown(text), public.send_report(text,text,text,text), public.admin_reports(), public.admin_close_report(bigint,text) to authenticated;

-- Admin dashboard notifications and personal preferences.
-- All tables are additive; existing marketplace and payment settings are not changed.

create table if not exists public.admin_notifications (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (event_type in ('quote_request', 'team_application')),
  title text not null,
  message text not null,
  entity_type text not null check (entity_type in ('quote_request', 'team_application')),
  entity_id uuid not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (admin_user_id, entity_type, entity_id)
);

alter table public.admin_notifications enable row level security;
revoke all on public.admin_notifications from public, anon, authenticated;
grant select on public.admin_notifications to authenticated;
grant update (read_at) on public.admin_notifications to authenticated;

drop policy if exists "Admins read their notifications" on public.admin_notifications;
create policy "Admins read their notifications"
on public.admin_notifications for select to authenticated
using (admin_user_id = (select auth.uid()) and (select private.is_admin()));

drop policy if exists "Admins update their notifications" on public.admin_notifications;
create policy "Admins update their notifications"
on public.admin_notifications for update to authenticated
using (admin_user_id = (select auth.uid()) and (select private.is_admin()))
with check (admin_user_id = (select auth.uid()) and (select private.is_admin()));

create index if not exists admin_notifications_unread_idx
on public.admin_notifications (admin_user_id, created_at desc)
where read_at is null;

create table if not exists public.admin_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  preferences jsonb not null default '{"theme":"system","compact_mode":false,"default_range":"30d"}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint admin_preferences_shape check (
    jsonb_typeof(preferences) = 'object'
    and preferences->>'theme' in ('system','light','dark')
    and preferences ? 'theme'
    and preferences ? 'default_range'
    and preferences ? 'compact_mode'
    and preferences->>'default_range' in ('7d','30d','90d','12m')
    and jsonb_typeof(preferences->'compact_mode') = 'boolean'
  )
);

alter table public.admin_preferences enable row level security;
revoke all on public.admin_preferences from public, anon, authenticated;
grant select, insert on public.admin_preferences to authenticated;
grant update (preferences) on public.admin_preferences to authenticated;

drop policy if exists "Admins read their preferences" on public.admin_preferences;
create policy "Admins read their preferences"
on public.admin_preferences for select to authenticated
using (user_id = (select auth.uid()) and (select private.is_admin()));

drop policy if exists "Admins insert their preferences" on public.admin_preferences;
create policy "Admins insert their preferences"
on public.admin_preferences for insert to authenticated
with check (user_id = (select auth.uid()) and (select private.is_admin()));

drop policy if exists "Admins update their preferences" on public.admin_preferences;
create policy "Admins update their preferences"
on public.admin_preferences for update to authenticated
using (user_id = (select auth.uid()) and (select private.is_admin()))
with check (user_id = (select auth.uid()) and (select private.is_admin()));

create or replace function private.notify_admins_of_quote_request()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
begin
  insert into public.admin_notifications (admin_user_id, event_type, title, message, entity_type, entity_id)
  select a.user_id, 'quote_request', 'New quote request', 'A new quote request was submitted by ' || new.name || ' for ' || new.service || '.', 'quote_request', new.id
  from public.admin_users a
  on conflict (admin_user_id, entity_type, entity_id) do nothing;
  return new;
end;
$$;

revoke all on function private.notify_admins_of_quote_request() from public, anon, authenticated;

create or replace function private.notify_admins_of_team_application()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
begin
  insert into public.admin_notifications (admin_user_id, event_type, title, message, entity_type, entity_id)
  select a.user_id, 'team_application', 'New Venus team application', 'A new team application was submitted by ' || new.first_name || ' ' || new.last_name || '.', 'team_application', new.user_id
  from public.admin_users a
  on conflict (admin_user_id, entity_type, entity_id) do nothing;
  return new;
end;
$$;

revoke all on function private.notify_admins_of_team_application() from public, anon, authenticated;

drop trigger if exists admin_notify_quote_request on public.quote_requests;
create trigger admin_notify_quote_request
after insert on public.quote_requests
for each row execute function private.notify_admins_of_quote_request();

drop trigger if exists admin_notify_team_application on public.venus_team_applications;
create trigger admin_notify_team_application
after insert on public.venus_team_applications
for each row execute function private.notify_admins_of_team_application();

-- Surface already-pending work once, without duplicating notifications.
insert into public.admin_notifications (admin_user_id, event_type, title, message, entity_type, entity_id)
select a.user_id, 'quote_request', 'Pending quote request', 'A quote request from ' || q.name || ' is awaiting review.', 'quote_request', q.id
from public.admin_users a cross join public.quote_requests q
where q.status = 'new'
on conflict (admin_user_id, entity_type, entity_id) do nothing;

insert into public.admin_notifications (admin_user_id, event_type, title, message, entity_type, entity_id)
select a.user_id, 'team_application', 'Pending Venus team application', 'A team application from ' || t.first_name || ' ' || t.last_name || ' is awaiting review.', 'team_application', t.user_id
from public.admin_users a cross join public.venus_team_applications t
where t.status = 'pending'
on conflict (admin_user_id, entity_type, entity_id) do nothing;

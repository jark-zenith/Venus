-- Visitor messages for the public "Chat with Pruden" contact widget.
-- Visitors can submit only; all reads and status changes are restricted to Venus admins.

alter table public.admin_notifications
  drop constraint if exists admin_notifications_event_type_check,
  drop constraint if exists admin_notifications_entity_type_check;

alter table public.admin_notifications
  add constraint admin_notifications_event_type_check
    check (event_type in ('quote_request', 'team_application', 'visitor_message')),
  add constraint admin_notifications_entity_type_check
    check (entity_type in ('quote_request', 'team_application', 'visitor_message'));

create table public.visitor_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid default auth.uid() references auth.users(id) on delete set null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  email text not null check (
    char_length(email) <= 254
    and email ~* '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$'
  ),
  message text not null check (char_length(btrim(message)) between 20 and 3000),
  source_path text not null default '/'
    check (char_length(source_path) <= 300 and source_path like '/%'),
  status text not null default 'new'
    check (status in ('new', 'read', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index visitor_messages_created_idx
  on public.visitor_messages (created_at desc);
create index visitor_messages_unread_idx
  on public.visitor_messages (created_at desc)
  where status = 'new';
create index visitor_messages_email_created_idx
  on public.visitor_messages (lower(email), created_at desc);

alter table public.visitor_messages enable row level security;
revoke all on public.visitor_messages from public, anon, authenticated;
grant insert (name, email, message, source_path) on public.visitor_messages to anon, authenticated;
grant select on public.visitor_messages to authenticated;
grant update (status) on public.visitor_messages to authenticated;

create policy "Visitors submit messages"
  on public.visitor_messages for insert to anon, authenticated
  with check (
    status = 'new'
    and (user_id is null or user_id = (select auth.uid()))
  );

create policy "Admins read visitor messages"
  on public.visitor_messages for select to authenticated
  using ((select private.is_admin()));

create policy "Admins update visitor message status"
  on public.visitor_messages for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create or replace function private.throttle_visitor_messages()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
begin
  if (
    select count(*)
    from public.visitor_messages
    where lower(email) = lower(new.email)
      and created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception 'Too many messages for this email. Please try again later.';
  end if;

  if (
    select count(*)
    from public.visitor_messages
    where created_at > now() - interval '1 minute'
  ) >= 30 then
    raise exception 'Venus is receiving many messages. Please try again shortly.';
  end if;

  return new;
end;
$$;
revoke all on function private.throttle_visitor_messages() from public, anon, authenticated;

create trigger visitor_messages_throttle
  before insert on public.visitor_messages
  for each row execute function private.throttle_visitor_messages();

create trigger visitor_messages_touch
  before update on public.visitor_messages
  for each row execute function private.touch_updated_at();

create or replace function private.notify_admins_of_visitor_message()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
begin
  insert into public.admin_notifications (
    admin_user_id, event_type, title, message, entity_type, entity_id
  )
  select
    a.user_id,
    'visitor_message',
    'New visitor message',
    'A new message was submitted by ' || new.name || '.',
    'visitor_message',
    new.id
  from public.admin_users a
  on conflict (admin_user_id, entity_type, entity_id) do nothing;

  return new;
end;
$$;
revoke all on function private.notify_admins_of_visitor_message() from public, anon, authenticated;

create trigger admin_notify_visitor_message
  after insert on public.visitor_messages
  for each row execute function private.notify_admins_of_visitor_message();

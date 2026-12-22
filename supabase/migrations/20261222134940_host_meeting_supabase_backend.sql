-- Host Meeting persistence, private Realtime access and private file storage.
-- This migration is additive. It is committed to source control and tested with
-- PGlite; production application is intentionally a separate approval step.

-- Anonymous attendees must be able to join without a Venus client/freelancer
-- profile. Permanent Venus accounts still follow the existing profile rules.
create or replace function private.handle_new_venus_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_provider text := lower(coalesce(new.raw_app_meta_data ->> 'provider', 'email'));
  v_full_name text := btrim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''));
  v_account_type text := lower(coalesce(new.raw_user_meta_data ->> 'account_type', ''));
  v_first_name text := btrim(coalesce(
    new.raw_user_meta_data ->> 'first_name',
    new.raw_user_meta_data ->> 'given_name',
    nullif(split_part(v_full_name, ' ', 1), '')
  ));
  v_last_name text := btrim(coalesce(
    new.raw_user_meta_data ->> 'last_name',
    new.raw_user_meta_data ->> 'family_name',
    nullif(btrim(regexp_replace(v_full_name, '^\S+\s*', '')), '')
  ));
begin
  -- Supabase anonymous Auth users are meeting guests, not Venus client/freelancer
  -- profiles. They receive no business workspace or profile row.
  if coalesce(new.is_anonymous, false) then
    return new;
  end if;

  -- Preserve the existing Google OAuth onboarding path: Google users may
  -- create an incomplete profile and choose their account type afterwards.
  if v_provider = 'google' and v_account_type = '' then
    v_account_type := null;
  elsif v_account_type not in ('client', 'freelancer') then
    raise exception 'A valid Venus account type is required';
  end if;

  if v_provider <> 'google' and (
    char_length(coalesce(v_first_name, '')) not between 1 and 80
    or char_length(coalesce(v_last_name, '')) not between 1 and 80
  ) then
    raise exception 'A first name and last name are required';
  end if;

  if v_first_name is not null and char_length(v_first_name) > 80 then
    v_first_name := left(v_first_name, 80);
  end if;
  if v_last_name is not null and char_length(v_last_name) > 80 then
    v_last_name := left(v_last_name, 80);
  end if;

  insert into public.profiles (id, first_name, last_name, account_type)
  values (new.id, nullif(v_first_name, ''), nullif(v_last_name, ''), nullif(v_account_type, ''));

  return new;
end;
$function$;

create table public.host_meetings (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z]{3}-[a-z]{4}-[a-z]{3}$'),
  host_user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 120),
  room_id text not null check (room_id ~ '^[a-z0-9-]{2,48}$'),
  password_salt bytea not null,
  password_hash bytea not null,
  host_key_salt bytea not null,
  host_key_hash bytea not null,
  capacity integer not null check (capacity between 2 and 8),
  atmosphere text not null default 'golden' check (atmosphere in ('morning', 'golden', 'night')),
  appearance text not null default 'venus' check (char_length(appearance) <= 40),
  branding text not null default '' check (char_length(branding) <= 60),
  lobby boolean not null default true,
  entry text not null default 'individual' check (entry in ('individual', 'together')),
  in_person boolean not null default false,
  billing_plan text not null default 'none' check (billing_plan in ('none', 'prepaid', 'metered')),
  billing_hours integer check (billing_hours between 1 and 8),
  billing_amount_minor bigint not null default 0 check (billing_amount_minor >= 0),
  billing_currency text not null default 'USD' check (billing_currency in ('USD', 'KES')),
  status text not null default 'scheduled' check (status in ('scheduled', 'active', 'ended', 'expired')),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  ends_at timestamptz,
  ended_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint host_meetings_prepaid_hours check (billing_plan <> 'prepaid' or billing_hours is not null)
);

create index host_meetings_host_created_idx on public.host_meetings(host_user_id, created_at desc);
create index host_meetings_status_created_idx on public.host_meetings(status, created_at);

create table public.host_meeting_participants (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.host_meetings(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('host', 'guest')),
  seat integer not null default 0 check (seat >= 0),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  avatar jsonb not null default '{}'::jsonb check (jsonb_typeof(avatar) = 'object'),
  state text not null default 'admitted' check (state in ('waiting', 'admitted', 'left', 'removed')),
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  left_at timestamptz,
  unique (meeting_id, user_id)
);
create index host_meeting_participants_user_idx on public.host_meeting_participants(user_id, meeting_id);
create index host_meeting_participants_room_idx on public.host_meeting_participants(meeting_id, state);

create table public.host_meeting_messages (
  id bigint generated always as identity primary key,
  meeting_id uuid not null references public.host_meetings(id) on delete cascade,
  participant_id uuid references public.host_meeting_participants(id) on delete set null,
  kind text not null check (kind in ('chat', 'presentation', 'attendance', 'system')),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now()
);
create index host_meeting_messages_room_idx on public.host_meeting_messages(meeting_id, id);

create table public.host_meeting_files (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.host_meetings(id) on delete cascade,
  participant_id uuid not null references public.host_meeting_participants(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 160),
  mime_type text not null check (mime_type in ('application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif')),
  size_bytes bigint not null check (size_bytes between 1 and 26214400),
  created_at timestamptz not null default now()
);
create index host_meeting_files_room_idx on public.host_meeting_files(meeting_id, created_at desc);

create table public.host_meeting_payment_intents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_email text not null check (char_length(customer_email) between 5 and 254),
  meeting_id uuid references public.host_meetings(id) on delete set null,
  plan text not null check (plan in ('prepaid', 'metered')),
  hours integer check (hours between 1 and 8),
  amount_minor bigint not null check (amount_minor >= 0),
  currency text not null check (currency in ('USD', 'KES')),
  provider text not null default 'paystack' check (provider = 'paystack'),
  reference text not null unique,
  checkout_url text,
  return_url text not null check (char_length(return_url) <= 500),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'review_required', 'expired', 'consumed')),
  gateway_transaction_id text,
  gateway_response text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '1 hour'),
  verified_at timestamptz,
  consumed_at timestamptz,
  constraint host_meeting_payment_plan_hours check ((plan = 'prepaid' and hours is not null) or (plan = 'metered' and hours is null))
);
create index host_meeting_payment_user_idx on public.host_meeting_payment_intents(user_id, created_at desc);
create index host_meeting_payment_status_idx on public.host_meeting_payment_intents(status, expires_at);

-- Atomically consume a paid/metered intent and create the room + host participant.
-- The Edge Function uses the service role; browsers cannot call this function.
create or replace function public.create_host_meeting(
  p_intent_id uuid,
  p_user_id uuid,
  p_code text,
  p_title text,
  p_room_id text,
  p_password_salt bytea,
  p_password_hash bytea,
  p_host_key_salt bytea,
  p_host_key_hash bytea,
  p_capacity integer,
  p_atmosphere text,
  p_appearance text,
  p_branding text,
  p_lobby boolean,
  p_entry text,
  p_in_person boolean,
  p_plan text,
  p_hours integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_intent public.host_meeting_payment_intents%rowtype;
  v_meeting public.host_meetings%rowtype;
begin
  select * into v_intent
  from public.host_meeting_payment_intents
  where id = p_intent_id and user_id = p_user_id
  for update;

  if not found then
    raise exception 'Meeting payment intent not found';
  end if;
  if v_intent.meeting_id is not null then
    raise exception 'Meeting payment intent has already been used';
  end if;
  if v_intent.expires_at <= now() and v_intent.status <> 'paid' then
    raise exception 'Meeting payment intent has expired';
  end if;
  if v_intent.plan <> p_plan then
    raise exception 'Meeting plan does not match the payment intent';
  end if;
  if p_plan = 'prepaid' and (v_intent.status <> 'paid' or v_intent.hours is distinct from p_hours) then
    raise exception 'Prepaid meeting payment has not been verified';
  end if;
  if p_plan = 'metered' and (v_intent.status <> 'pending' or v_intent.hours is not null or p_hours is not null) then
    raise exception 'Metered billing intent is not valid';
  end if;
  if p_plan not in ('prepaid', 'metered') then
    raise exception 'Unsupported meeting plan';
  end if;

  insert into public.host_meetings (
    code, host_user_id, title, room_id, password_salt, password_hash,
    host_key_salt, host_key_hash, capacity, atmosphere, appearance,
    branding, lobby, entry, in_person, billing_plan, billing_hours,
    billing_amount_minor, billing_currency
  ) values (
    p_code, p_user_id, p_title, p_room_id, p_password_salt, p_password_hash,
    p_host_key_salt, p_host_key_hash, p_capacity, p_atmosphere, p_appearance,
    p_branding, p_lobby, p_entry, p_in_person, p_plan, p_hours,
    v_intent.amount_minor, v_intent.currency
  ) returning * into v_meeting;

  insert into public.host_meeting_participants (
    meeting_id, user_id, role, seat, display_name, state
  ) values (
    v_meeting.id, p_user_id, 'host', 0, 'Host', 'admitted'
  );

  update public.host_meeting_payment_intents
  set meeting_id = v_meeting.id,
      status = case when p_plan = 'prepaid' then 'consumed' else 'pending' end,
      consumed_at = case when p_plan = 'prepaid' then now() else null end
  where id = v_intent.id;

  return to_jsonb(v_meeting);
end;
$function$;

revoke all on function public.create_host_meeting(
  uuid, uuid, text, text, text, bytea, bytea, bytea, bytea, integer,
  text, text, text, boolean, text, boolean, text, integer
) from public, anon, authenticated;
grant execute on function public.create_host_meeting(
  uuid, uuid, text, text, text, bytea, bytea, bytea, bytea, integer,
  text, text, text, boolean, text, boolean, text, integer
) to service_role;

-- Helpers are kept in the unexposed private schema. They intentionally use
-- auth.uid() and never trust user_metadata for authorization.
create or replace function private.is_host_meeting_participant(p_meeting_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.host_meeting_participants p
    where p.meeting_id = p_meeting_id
      and p.user_id = auth.uid()
      and p.state in ('waiting', 'admitted')
  );
$$;

create or replace function private.is_host_meeting_admitted(p_meeting_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.host_meeting_participants p
    join public.host_meetings m on m.id = p.meeting_id
    where p.meeting_id = p_meeting_id
      and p.user_id = auth.uid()
      and p.state = 'admitted'
      and m.status in ('scheduled', 'active')
      and (m.ends_at is null or m.ends_at > now())
  );
$$;

revoke all on function private.is_host_meeting_participant(uuid) from public, anon;
revoke all on function private.is_host_meeting_admitted(uuid) from public, anon;
grant execute on function private.is_host_meeting_participant(uuid) to authenticated, service_role;
grant execute on function private.is_host_meeting_admitted(uuid) to authenticated, service_role;
grant usage on schema private to authenticated, service_role;

alter table public.host_meetings enable row level security;
alter table public.host_meeting_participants enable row level security;
alter table public.host_meeting_messages enable row level security;
alter table public.host_meeting_files enable row level security;
alter table public.host_meeting_payment_intents enable row level security;

revoke all on public.host_meetings, public.host_meeting_participants, public.host_meeting_messages,
  public.host_meeting_files, public.host_meeting_payment_intents from public, anon, authenticated;
grant select on public.host_meetings, public.host_meeting_participants, public.host_meeting_messages,
  public.host_meeting_files to authenticated;
grant select on public.host_meeting_payment_intents to authenticated;
grant all on public.host_meetings, public.host_meeting_participants, public.host_meeting_messages,
  public.host_meeting_files, public.host_meeting_payment_intents to service_role;

create policy "Meeting participants can read their meeting"
  on public.host_meetings for select to authenticated
  using (private.is_host_meeting_participant(id));

create policy "Meeting participants can read room participants"
  on public.host_meeting_participants for select to authenticated
  using (private.is_host_meeting_participant(meeting_id));

create policy "Meeting participants can read room messages"
  on public.host_meeting_messages for select to authenticated
  using (private.is_host_meeting_participant(meeting_id));

create policy "Meeting participants can read room file metadata"
  on public.host_meeting_files for select to authenticated
  using (private.is_host_meeting_participant(meeting_id));

create policy "Users can read their own meeting payments"
  on public.host_meeting_payment_intents for select to authenticated
  using (user_id = (select auth.uid()));

-- A private Storage bucket; only active room members can read/upload to that
-- meeting's UUID folder. File metadata is created by the trusted Edge Function.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('host-meeting-files', 'host-meeting-files', false, 26214400,
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Meeting members can read their private uploads"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'host-meeting-files'
    and exists (
      select 1 from public.host_meeting_files f
      where f.storage_path = name
        and private.is_host_meeting_participant(f.meeting_id)
    )
  );

create policy "Meeting members can upload into their meeting folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'host-meeting-files'
    and exists (
      select 1 from public.host_meeting_participants p
      where p.user_id = (select auth.uid())
        and p.state = 'admitted'
        and exists (
          select 1 from public.host_meetings m
          where m.id = p.meeting_id
            and m.status in ('scheduled', 'active')
            and (m.ends_at is null or m.ends_at > now())
        )
        and name like p.meeting_id::text || '/%'
    )
  );

-- Realtime is provisioned by Supabase. Every participant can subscribe to
-- server events and presence, but a client can publish signals only to its
-- own participant-specific topic. This prevents spoofing another participant.
do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute 'grant select, insert on realtime.messages to authenticated, service_role';

    execute $policy$
      create policy "Meeting members can receive server events"
      on realtime.messages for select to authenticated
      using (
        realtime.messages.extension = 'broadcast'
        and exists (
          select 1 from public.host_meeting_participants p
          join public.host_meetings m on m.id = p.meeting_id
          where p.user_id = (select auth.uid())
            and p.state in ('waiting', 'admitted')
            and m.status in ('scheduled', 'active')
            and realtime.topic() = 'meeting:' || p.meeting_id::text || ':events'
        )
      )
    $policy$;

    execute $policy$
      create policy "Meeting members can receive participant presence"
      on realtime.messages for select to authenticated
      using (
        realtime.messages.extension = 'presence'
        and realtime.topic() ~ '^meeting:[0-9a-f-]{36}:presence:[0-9a-f-]{36}$'
        and exists (
          select 1 from public.host_meeting_participants receiver
          join public.host_meetings m on m.id = receiver.meeting_id
          join public.host_meeting_participants sender
            on sender.meeting_id = receiver.meeting_id
           and sender.id::text = split_part(realtime.topic(), ':', 4)
           and sender.state = 'admitted'
          where receiver.user_id = (select auth.uid())
            and receiver.state = 'admitted'
            and m.status in ('scheduled', 'active')
            and (m.ends_at is null or m.ends_at > now())
        )
      )
    $policy$;

    execute $policy$
      create policy "Participants can publish only to their own presence topic"
      on realtime.messages for insert to authenticated
      with check (
        realtime.messages.extension = 'presence'
        and exists (
          select 1 from public.host_meeting_participants p
          join public.host_meetings m on m.id = p.meeting_id
          where p.user_id = (select auth.uid())
            and p.state = 'admitted'
            and m.status in ('scheduled', 'active')
            and (m.ends_at is null or m.ends_at > now())
            and realtime.topic() = 'meeting:' || p.meeting_id::text || ':presence:' || p.id::text
        )
      )
    $policy$;

    execute $policy$
      create policy "Meeting members can receive participant signals"
      on realtime.messages for select to authenticated
      using (
        realtime.messages.extension = 'broadcast'
        and realtime.topic() ~ '^meeting:[0-9a-f-]{36}:signals:[0-9a-f-]{36}$'
        and exists (
          select 1 from public.host_meeting_participants receiver
          join public.host_meetings m on m.id = receiver.meeting_id
          join public.host_meeting_participants sender
            on sender.meeting_id = receiver.meeting_id
           and sender.id::text = split_part(realtime.topic(), ':', 4)
           and sender.state = 'admitted'
          where receiver.user_id = (select auth.uid())
            and receiver.state = 'admitted'
            and m.status in ('scheduled', 'active')
            and (m.ends_at is null or m.ends_at > now())
        )
      )
    $policy$;

    execute $policy$
      create policy "Participants can publish only to their own signal topic"
      on realtime.messages for insert to authenticated
      with check (
        realtime.messages.extension = 'broadcast'
        and exists (
          select 1 from public.host_meeting_participants p
          join public.host_meetings m on m.id = p.meeting_id
          where p.user_id = (select auth.uid())
            and p.state = 'admitted'
            and m.status in ('scheduled', 'active')
            and (m.ends_at is null or m.ends_at > now())
            and realtime.topic() = 'meeting:' || p.meeting_id::text || ':signals:' || p.id::text
        )
      )
    $policy$;
  end if;
end $$;

-- Retain least-privilege grants even if a project's default grants are broad.
revoke all on public.host_meetings, public.host_meeting_participants, public.host_meeting_messages,
  public.host_meeting_files, public.host_meeting_payment_intents from anon;

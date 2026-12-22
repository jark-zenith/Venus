-- Admin management of Host Meeting (the Venus virtual meeting rooms).
-- Additive: a new "meetings.manage" staff permission plus read-only admin
-- RPCs. Ending meetings and removing attendees goes through the host-meeting
-- Edge Function so connected attendees are notified in real time.
-- Not applied to production. Apply only with explicit approval.

alter table public.staff_permissions drop constraint if exists staff_permissions_permission_check;
alter table public.staff_permissions add constraint staff_permissions_permission_check check (permission in (
  'analytics.view', 'finance.view', 'finance.manage', 'operations.manage',
  'catalogue.manage', 'projects.manage', 'support.manage', 'users.view',
  'meetings.manage'     -- virtual meetings: list, inspect, end, remove attendees
));

create or replace function public.admin_grant_staff_permission(p_email text, p_permission text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_user_id uuid;
begin
  if not private.is_admin() then
    raise exception 'Only Venus owners can grant staff access.' using errcode = '42501';
  end if;
  if p_permission is null or p_permission not in (
    'analytics.view', 'finance.view', 'finance.manage', 'operations.manage',
    'catalogue.manage', 'projects.manage', 'support.manage', 'users.view',
    'meetings.manage'
  ) then
    raise exception 'Unknown permission.' using errcode = '22023';
  end if;
  if p_note is not null and char_length(p_note) > 300 then
    raise exception 'Keep the note under 300 characters.' using errcode = '22023';
  end if;

  select u.id into v_user_id
  from auth.users u
  where lower(u.email) = lower(btrim(coalesce(p_email, '')))
  limit 1;
  if v_user_id is null then
    raise exception 'No Venus account uses that email address. Ask the person to sign up first.' using errcode = 'P0002';
  end if;

  insert into public.staff_permissions (user_id, permission, note, granted_by)
  values (v_user_id, p_permission, nullif(btrim(coalesce(p_note, '')), ''), v_actor)
  on conflict (user_id, permission) do update
    set note = excluded.note, granted_by = excluded.granted_by, granted_at = now();

  insert into public.audit_log (actor_id, action, entity, entity_id, meta)
  values (v_actor, 'GRANT_PERMISSION', 'staff_permissions', v_user_id::text,
          jsonb_build_object('permission', p_permission, 'note', p_note));

  return jsonb_build_object('user_id', v_user_id, 'permission', p_permission);
end;
$$;

revoke all on function public.admin_grant_staff_permission(text, text, text) from public, anon;
grant execute on function public.admin_grant_staff_permission(text, text, text) to authenticated;

-- List meetings with host, attendance and payment summary. No passwords,
-- host keys, chat content or file contents are returned.
create or replace function public.admin_host_meetings(p_status text default null, p_search text default null, p_limit integer default 200)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_status text := nullif(btrim(coalesce(p_status, '')), '');
  v_search text := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 500);
begin
  if not private.has_permission('meetings.manage') then
    raise exception 'You need virtual meeting access.' using errcode = '42501';
  end if;
  if v_status is not null and v_status not in ('scheduled', 'active', 'ended', 'expired') then
    raise exception 'Unknown meeting status.' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(item order by created_at desc)
    from (
      select m.created_at, jsonb_build_object(
        'id', m.id,
        'code', m.code,
        'title', m.title,
        'room_id', m.room_id,
        'status', m.status,
        'capacity', m.capacity,
        'lobby', m.lobby,
        'billing_plan', m.billing_plan,
        'billing_hours', m.billing_hours,
        'billing_amount_minor', m.billing_amount_minor,
        'billing_currency', m.billing_currency,
        'created_at', m.created_at,
        'started_at', m.started_at,
        'ends_at', m.ends_at,
        'ended_at', m.ended_at,
        'host_user_id', m.host_user_id,
        'host_email', u.email,
        'host_name', nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''),
        'participants', (select count(*) from public.host_meeting_participants hp where hp.meeting_id = m.id),
        'admitted', (select count(*) from public.host_meeting_participants hp where hp.meeting_id = m.id and hp.state = 'admitted'),
        'waiting', (select count(*) from public.host_meeting_participants hp where hp.meeting_id = m.id and hp.state = 'waiting'),
        'files', (select count(*) from public.host_meeting_files f where f.meeting_id = m.id),
        'payment_status', (
          select pi.status from public.host_meeting_payment_intents pi
          where pi.meeting_id = m.id order by pi.created_at desc limit 1
        )
      ) as item
      from public.host_meetings m
      left join auth.users u on u.id = m.host_user_id
      left join public.profiles p on p.id = m.host_user_id
      where (v_status is null or m.status = v_status)
        and (
          v_search is null
          or m.code like '%' || v_search || '%'
          or lower(m.title) like '%' || v_search || '%'
          or lower(coalesce(u.email, '')) like '%' || v_search || '%'
        )
      order by m.created_at desc
      limit v_limit
    ) rows
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_host_meetings(text, text, integer) from public, anon;
grant execute on function public.admin_host_meetings(text, text, integer) to authenticated;

-- One meeting: attendees, shared file metadata and payment records.
create or replace function public.admin_host_meeting_detail(p_meeting_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not private.has_permission('meetings.manage') then
    raise exception 'You need virtual meeting access.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'id', m.id,
    'code', m.code,
    'title', m.title,
    'status', m.status,
    'capacity', m.capacity,
    'lobby', m.lobby,
    'entry', m.entry,
    'billing_plan', m.billing_plan,
    'billing_amount_minor', m.billing_amount_minor,
    'billing_currency', m.billing_currency,
    'created_at', m.created_at,
    'started_at', m.started_at,
    'ends_at', m.ends_at,
    'ended_at', m.ended_at,
    'host_email', u.email,
    'chat_messages', (select count(*) from public.host_meeting_messages hm where hm.meeting_id = m.id and hm.kind = 'chat'),
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', hp.id,
        'display_name', hp.display_name,
        'role', hp.role,
        'state', hp.state,
        'email', pu.email,
        'guest_account', coalesce(pu.is_anonymous, false),
        'joined_at', hp.joined_at,
        'last_seen_at', hp.last_seen_at,
        'left_at', hp.left_at
      ) order by hp.role, hp.joined_at)
      from public.host_meeting_participants hp
      left join auth.users pu on pu.id = hp.user_id
      where hp.meeting_id = m.id
    ), '[]'::jsonb),
    'files', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id,
        'file_name', f.file_name,
        'mime_type', f.mime_type,
        'size_bytes', f.size_bytes,
        'uploaded_by', fp.display_name,
        'created_at', f.created_at
      ) order by f.created_at desc)
      from public.host_meeting_files f
      left join public.host_meeting_participants fp on fp.id = f.participant_id
      where f.meeting_id = m.id
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'reference', pi.reference,
        'plan', pi.plan,
        'hours', pi.hours,
        'amount_minor', pi.amount_minor,
        'currency', pi.currency,
        'status', pi.status,
        'customer_email', pi.customer_email,
        'created_at', pi.created_at,
        'verified_at', pi.verified_at
      ) order by pi.created_at desc)
      from public.host_meeting_payment_intents pi
      where pi.meeting_id = m.id
    ), '[]'::jsonb)
  )
  into v_result
  from public.host_meetings m
  left join auth.users u on u.id = m.host_user_id
  where m.id = p_meeting_id;

  if v_result is null then
    raise exception 'Meeting not found.' using errcode = 'P0002';
  end if;
  return v_result;
end;
$$;

revoke all on function public.admin_host_meeting_detail(uuid) from public, anon;
grant execute on function public.admin_host_meeting_detail(uuid) to authenticated;

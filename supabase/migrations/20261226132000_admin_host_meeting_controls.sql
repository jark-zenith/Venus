-- Administrative state and audit history for Venus Host Meeting controls.
-- Additive only: no meeting records, payment records, or existing policies are changed.
-- The RPC is protected by the same owner/staff permission and AAL2 gate as meeting management.

create or replace function public.admin_host_meeting_controls(p_meeting_id uuid, p_limit integer default 40)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 100);
begin
  if not private.has_permission('meetings.manage') then
    raise exception 'You need virtual meeting access.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'in_person', m.in_person,
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'action', recent.action,
        'actor_email', actor.email,
        'created_at', recent.created_at,
        'meta', recent.meta
      ) order by recent.created_at desc)
      from (
        select al.actor_id, al.action, al.created_at, al.meta
        from public.audit_log al
        where al.entity = 'host_meetings'
          and al.entity_id = m.id::text
          and al.action like 'ADMIN_%'
        order by al.created_at desc
        limit v_limit
      ) recent
      left join auth.users actor on actor.id = recent.actor_id
    ), '[]'::jsonb)
  )
  into v_result
  from public.host_meetings m
  where m.id = p_meeting_id;

  if v_result is null then
    raise exception 'Meeting not found.' using errcode = 'P0002';
  end if;
  return v_result;
end;
$$;

revoke all on function public.admin_host_meeting_controls(uuid, integer) from public, anon;
grant execute on function public.admin_host_meeting_controls(uuid, integer) to authenticated;

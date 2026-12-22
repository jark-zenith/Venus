-- Host Meeting access is tied to a registered Venus account.
-- Meeting codes and passwords remain the invitation credential; they do not
-- replace account authentication. Existing host keys remain host-only.
create or replace function private.is_registered_meeting_account(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select p_user_id is not null and exists (
    select 1
    from auth.users u
    where u.id = p_user_id
      and not coalesce(u.is_anonymous, false)
  );
$function$;

revoke all on function private.is_registered_meeting_account(uuid) from public, anon;
grant execute on function private.is_registered_meeting_account(uuid) to authenticated, service_role;

create or replace function private.is_registered_meeting_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select private.is_registered_meeting_account(auth.uid());
$function$;

revoke all on function private.is_registered_meeting_user() from public, anon;
grant execute on function private.is_registered_meeting_user() to authenticated, service_role;

create or replace function private.is_host_meeting_participant(p_meeting_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select private.is_registered_meeting_user() and exists (
    select 1
    from public.host_meeting_participants p
    where p.meeting_id = p_meeting_id
      and p.user_id = auth.uid()
      and p.state in ('waiting', 'admitted')
  );
$function$;

create or replace function private.is_host_meeting_admitted(p_meeting_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select private.is_registered_meeting_user() and exists (
    select 1
    from public.host_meeting_participants p
    join public.host_meetings m on m.id = p.meeting_id
    where p.meeting_id = p_meeting_id
      and p.user_id = auth.uid()
      and p.state = 'admitted'
      and m.status in ('scheduled', 'active')
      and (m.ends_at is null or m.ends_at > now())
  );
$function$;

revoke all on function private.is_host_meeting_participant(uuid) from public, anon;
revoke all on function private.is_host_meeting_admitted(uuid) from public, anon;
grant execute on function private.is_host_meeting_participant(uuid) to authenticated, service_role;
grant execute on function private.is_host_meeting_admitted(uuid) to authenticated, service_role;

-- Hide legacy anonymous participant rows from registered room members.
drop policy if exists "Only registered accounts appear in Host Meeting participant lists"
  on public.host_meeting_participants;
create policy "Only registered accounts appear in Host Meeting participant lists"
  on public.host_meeting_participants
  as restrictive
  for select
  to authenticated
  using (private.is_registered_meeting_account(public.host_meeting_participants.user_id));

-- A participant's own payment records must also remain unavailable to
-- anonymous sessions that were created by older versions of the join flow.
drop policy if exists "Registered Venus accounts only read meeting payments"
  on public.host_meeting_payment_intents;
create policy "Registered Venus accounts only read meeting payments"
  on public.host_meeting_payment_intents
  as restrictive
  for select
  to authenticated
  using (private.is_registered_meeting_user());

-- Restrict only the Host Meeting bucket; other Venus Storage buckets retain
-- their existing access rules.
drop policy if exists "Registered Venus accounts only use Host Meeting files"
  on storage.objects;
create policy "Registered Venus accounts only use Host Meeting files"
  on storage.objects
  as restrictive
  for all
  to authenticated
  using (bucket_id <> 'host-meeting-files' or private.is_registered_meeting_user())
  with check (bucket_id <> 'host-meeting-files' or private.is_registered_meeting_user());

-- Realtime policies are permissive by default. This restrictive policy adds
-- an account-authentication requirement without changing participant topics.
do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists "Registered Venus accounts only use Host Meeting Realtime" on realtime.messages';
    execute $policy$
      create policy "Registered Venus accounts only use Host Meeting Realtime"
      on realtime.messages
      as restrictive
      for all
      to authenticated
      using (private.is_registered_meeting_user())
      with check (private.is_registered_meeting_user())
    $policy$;
  end if;
end $$;

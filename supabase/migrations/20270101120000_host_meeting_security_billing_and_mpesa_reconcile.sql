-- Host Meeting: admitted-only private content, secret-column lockdown,
-- rejoin blocking, unused payment resume support, unpaid metered invoices,
-- and M-Pesa callback reconciliation. Additive; do not edit earlier migrations.

-- Payment intent states used by resume, unpaid invoices and late callbacks.
alter table public.host_meeting_payment_intents
  drop constraint if exists host_meeting_payment_intents_status_check;
alter table public.host_meeting_payment_intents
  add constraint host_meeting_payment_intents_status_check
  check (status in (
    'pending', 'paid', 'failed', 'review_required', 'expired', 'consumed',
    'unpaid', 'needs_review'
  ));

create index if not exists mpesa_callbacks_checkout_request_id_idx
  on public.mpesa_callbacks (checkout_request_id, received_at desc);

-- Admitted members, including after the meeting ends, so history remains
-- available to people who were actually in the room.
create or replace function private.is_host_meeting_admitted_member(p_meeting_id uuid)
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
      and p.state = 'admitted'
  );
$function$;

-- Waiting guests may see the meeting row and their own participant record,
-- but not chat, files, other participants or live meeting events.
create or replace function private.is_host_meeting_waiting_member(p_meeting_id uuid)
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
      and p.state = 'waiting'
  );
$function$;

create or replace function private.is_host_meeting_lobby_or_admitted(p_meeting_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select private.is_host_meeting_admitted_member(p_meeting_id)
      or private.is_host_meeting_waiting_member(p_meeting_id);
$function$;

revoke all on function private.is_host_meeting_admitted_member(uuid) from public, anon;
revoke all on function private.is_host_meeting_waiting_member(uuid) from public, anon;
revoke all on function private.is_host_meeting_lobby_or_admitted(uuid) from public, anon;
grant execute on function private.is_host_meeting_admitted_member(uuid) to authenticated, service_role;
grant execute on function private.is_host_meeting_waiting_member(uuid) to authenticated, service_role;
grant execute on function private.is_host_meeting_lobby_or_admitted(uuid) to authenticated, service_role;

-- Keep the original helper for any remaining callers, but stop treating
-- waiting guests as full participants.
create or replace function private.is_host_meeting_participant(p_meeting_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select private.is_host_meeting_admitted_member(p_meeting_id);
$function$;

drop policy if exists "Meeting participants can read their meeting" on public.host_meetings;
create policy "Meeting participants can read their meeting"
  on public.host_meetings for select to authenticated
  using (private.is_host_meeting_lobby_or_admitted(id));

drop policy if exists "Meeting participants can read room participants" on public.host_meeting_participants;
create policy "Admitted members can read room participants"
  on public.host_meeting_participants for select to authenticated
  using (private.is_host_meeting_admitted_member(meeting_id));
create policy "Waiting guests can read their own participant row"
  on public.host_meeting_participants for select to authenticated
  using (
    user_id = (select auth.uid())
    and private.is_host_meeting_waiting_member(meeting_id)
  );

drop policy if exists "Meeting participants can read room messages" on public.host_meeting_messages;
create policy "Admitted members can read room messages"
  on public.host_meeting_messages for select to authenticated
  using (private.is_host_meeting_admitted_member(meeting_id));

drop policy if exists "Meeting participants can read room file metadata" on public.host_meeting_files;
create policy "Admitted members can read room file metadata"
  on public.host_meeting_files for select to authenticated
  using (private.is_host_meeting_admitted_member(meeting_id));

grant select on storage.objects to authenticated;
drop policy if exists "Meeting members can read their private uploads" on storage.objects;
create policy "Admitted members can read their private uploads"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'host-meeting-files'
    and exists (
      select 1 from public.host_meeting_files f
      where f.storage_path = name
        and private.is_host_meeting_admitted_member(f.meeting_id)
    )
  );

-- Hash columns must never be readable by browser clients.
revoke all on public.host_meetings from public, anon, authenticated;
grant select (
  id, code, host_user_id, title, room_id, capacity, atmosphere, appearance,
  branding, lobby, entry, in_person, billing_plan, billing_hours,
  billing_amount_minor, billing_currency, status, created_at, started_at,
  ends_at, ended_at, updated_at
) on public.host_meetings to authenticated;
grant all on public.host_meetings to service_role;

do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists "Meeting members can receive server events" on realtime.messages';
    execute $policy$
      create policy "Admitted members can receive server events"
      on realtime.messages for select to authenticated
      using (
        realtime.messages.extension = 'broadcast'
        and exists (
          select 1 from public.host_meeting_participants p
          join public.host_meetings m on m.id = p.meeting_id
          where p.user_id = (select auth.uid())
            and p.state = 'admitted'
            and m.status in ('scheduled', 'active')
            and realtime.topic() = 'meeting:' || p.meeting_id::text || ':events'
        )
      )
    $policy$;

    execute 'drop policy if exists "Waiting guests can receive lobby events" on realtime.messages';
    execute $policy$
      create policy "Waiting guests can receive lobby events"
      on realtime.messages for select to authenticated
      using (
        realtime.messages.extension = 'broadcast'
        and exists (
          select 1 from public.host_meeting_participants p
          join public.host_meetings m on m.id = p.meeting_id
          where p.user_id = (select auth.uid())
            and p.state = 'waiting'
            and m.status in ('scheduled', 'active')
            and realtime.topic() = 'meeting:' || p.meeting_id::text || ':lobby:' || p.id::text
        )
      )
    $policy$;
  end if;
end $$;

-- Removed or rejected guests cannot be moved back to waiting/admitted except
-- through the host re-admit function, which sets a transaction-local flag.
create or replace function private.guard_host_meeting_participant_rejoin()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if tg_op = 'UPDATE'
     and old.state = 'removed'
     and new.state is distinct from 'removed'
     and current_setting('venus.allow_meeting_readmit', true) is distinct from 'on' then
    raise exception 'Removed or rejected participants cannot rejoin until the host re-admits them';
  end if;
  return new;
end;
$function$;

drop trigger if exists host_meeting_participants_block_rejoin on public.host_meeting_participants;
create trigger host_meeting_participants_block_rejoin
  before update on public.host_meeting_participants
  for each row
  execute function private.guard_host_meeting_participant_rejoin();

create or replace function public.readmit_host_meeting_participant(
  p_meeting_id uuid,
  p_participant_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_meeting public.host_meetings%rowtype;
  v_person public.host_meeting_participants%rowtype;
  v_state text;
begin
  select * into v_meeting from public.host_meetings where id = p_meeting_id;
  if not found then
    raise exception 'Meeting not found';
  end if;
  if v_meeting.status in ('ended', 'expired') then
    raise exception 'This meeting has ended';
  end if;

  select * into v_person
  from public.host_meeting_participants
  where id = p_participant_id and meeting_id = p_meeting_id
  for update;
  if not found then
    raise exception 'Participant not found';
  end if;
  if v_person.role = 'host' then
    raise exception 'The host cannot be re-admitted';
  end if;
  if v_person.state <> 'removed' then
    raise exception 'Only a removed or rejected participant can be re-admitted';
  end if;

  v_state := case
    when v_meeting.lobby or v_meeting.entry = 'together' then 'waiting'
    else 'admitted'
  end;

  perform set_config('venus.allow_meeting_readmit', 'on', true);
  update public.host_meeting_participants
  set state = v_state, left_at = null, last_seen_at = now()
  where id = v_person.id
  returning * into v_person;

  return to_jsonb(v_person);
end;
$function$;

revoke all on function public.readmit_host_meeting_participant(uuid, uuid) from public, anon, authenticated;
grant execute on function public.readmit_host_meeting_participant(uuid, uuid) to service_role;

-- Block a new metered meeting while the host still has an unpaid invoice.
create or replace function public.create_host_meeting(
  p_intent_id uuid, p_user_id uuid, p_code text, p_title text, p_room_id text,
  p_password_salt bytea, p_password_hash bytea, p_host_key_salt bytea, p_host_key_hash bytea,
  p_capacity integer, p_atmosphere text, p_appearance text, p_branding text,
  p_lobby boolean, p_entry text, p_in_person boolean, p_plan text, p_hours numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_intent public.host_meeting_payment_intents%rowtype;
  v_meeting public.host_meetings%rowtype;
  v_amount_minor bigint;
  v_currency text;
begin
  if p_capacity is null or p_capacity < 2 or p_capacity > 8 then
    raise exception 'Meeting capacity must be between 2 and 8';
  end if;

  if p_plan = 'none' then
    if p_intent_id is not null or p_hours is not null then
      raise exception 'Free administrator meetings cannot include a payment intent or paid duration';
    end if;
    if not exists (
      select 1 from public.admin_users as a
      join auth.users as u on u.id = a.user_id
      where a.user_id = p_user_id and lower(u.email) = 'jarkpruden@gmail.com'
    ) then
      raise exception 'Free meeting hosting is restricted to the designated Venus administrator';
    end if;
    v_amount_minor := 0;
    v_currency := 'USD';
  elsif p_plan in ('prepaid', 'metered') then
    if p_plan = 'metered' and exists (
      select 1
      from public.host_meeting_payment_intents i
      join public.host_meetings m on m.id = i.meeting_id
      where i.user_id = p_user_id
        and i.plan = 'metered'
        and m.status in ('ended', 'expired')
        and i.amount_minor > 0
        and i.status in ('unpaid', 'failed', 'pending', 'needs_review', 'review_required')
    ) then
      raise exception 'Pay the unpaid metered meeting invoice before hosting another metered meeting';
    end if;

    select * into v_intent from public.host_meeting_payment_intents
    where id = p_intent_id and user_id = p_user_id for update;
    if not found then raise exception 'Meeting payment intent not found'; end if;
    if v_intent.meeting_id is not null then raise exception 'Meeting payment intent has already been used'; end if;
    if v_intent.expires_at <= now() and v_intent.status <> 'paid' then raise exception 'Meeting payment intent has expired'; end if;
    if v_intent.plan <> p_plan then raise exception 'Meeting plan does not match the payment intent'; end if;
    if p_plan = 'prepaid' and (v_intent.status <> 'paid' or v_intent.hours is distinct from p_hours) then
      raise exception 'Prepaid meeting payment has not been verified';
    end if;
    if p_plan = 'metered' and (v_intent.status <> 'pending' or v_intent.hours is not null or p_hours is not null) then
      raise exception 'Metered billing intent is not valid';
    end if;
    v_amount_minor := v_intent.amount_minor;
    v_currency := v_intent.currency;
  else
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
    v_amount_minor, v_currency
  ) returning * into v_meeting;

  insert into public.host_meeting_participants (meeting_id, user_id, role, seat, display_name, state)
  values (v_meeting.id, p_user_id, 'host', 0, 'Host', 'admitted');

  if p_plan <> 'none' then
    update public.host_meeting_payment_intents
    set meeting_id = v_meeting.id,
        status = case when p_plan = 'prepaid' then 'consumed' else 'pending' end,
        consumed_at = case when p_plan = 'prepaid' then now() else null end
    where id = v_intent.id;
  end if;
  return to_jsonb(v_meeting);
end;
$function$;

revoke all on function public.create_host_meeting(
  uuid, uuid, text, text, text, bytea, bytea, bytea, bytea,
  integer, text, text, text, boolean, text, boolean, text, numeric
) from public, anon, authenticated;
grant execute on function public.create_host_meeting(
  uuid, uuid, text, text, text, bytea, bytea, bytea, bytea,
  integer, text, text, text, boolean, text, boolean, text, numeric
) to service_role;

-- Apply one stored or live M-Pesa result to a Host Meeting payment intent.
-- Late successes on failed/expired/unpaid rows move to needs_review.
create or replace function public.reconcile_host_meeting_mpesa_callback(
  p_checkout_request_id text,
  p_result_code integer,
  p_amount numeric,
  p_receipt text,
  p_result_desc text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_intent public.host_meeting_payment_intents%rowtype;
  v_updated integer := 0;
  v_receipt text := nullif(btrim(coalesce(p_receipt, '')), '');
  v_desc text := left(coalesce(p_result_desc, ''), 180);
begin
  if p_checkout_request_id is null or btrim(p_checkout_request_id) = '' then
    return jsonb_build_object('matched', false, 'reason', 'missing_checkout_request_id');
  end if;

  select * into v_intent
  from public.host_meeting_payment_intents
  where checkout_request_id = p_checkout_request_id
  for update;

  if not found then
    return jsonb_build_object('matched', false, 'reason', 'unmatched');
  end if;
  if v_intent.provider is distinct from 'mpesa' then
    return jsonb_build_object('matched', true, 'intent_id', v_intent.id, 'status', v_intent.status, 'reason', 'ignored_provider');
  end if;
  if v_intent.status in ('paid', 'consumed') then
    return jsonb_build_object('matched', true, 'intent_id', v_intent.id, 'status', v_intent.status, 'reason', 'already_paid');
  end if;

  if p_result_code = 0 then
    if v_receipt is null or p_amount is distinct from v_intent.amount_kes then
      update public.host_meeting_payment_intents
      set status = 'review_required',
          gateway_response = 'M-Pesa amount or receipt mismatch; manual review required'
      where id = v_intent.id
        and status not in ('paid', 'consumed');
      insert into public.audit_log (action, entity, entity_id, meta)
      values ('MPESA_MISMATCH', 'host_meeting_payment_intents', v_intent.id::text,
              jsonb_build_object('expected', v_intent.amount_kes, 'received', p_amount));
      return jsonb_build_object('matched', true, 'intent_id', v_intent.id, 'status', 'review_required');
    end if;

    if v_intent.status = 'pending' then
      update public.host_meeting_payment_intents
      set status = 'paid',
          mpesa_receipt = v_receipt,
          gateway_transaction_id = v_receipt,
          gateway_response = coalesce(nullif(v_desc, ''), 'M-Pesa payment confirmed'),
          verified_at = now()
      where id = v_intent.id and status = 'pending';
      get diagnostics v_updated = row_count;
      if v_updated > 0 then
        insert into public.audit_log (action, entity, entity_id, meta)
        values ('PAYMENT_SUCCEEDED', 'host_meeting_payment_intents', v_intent.id::text,
                jsonb_build_object('provider', 'mpesa', 'receipt', v_receipt));
        return jsonb_build_object('matched', true, 'intent_id', v_intent.id, 'status', 'paid', 'updated', true);
      end if;
      return jsonb_build_object('matched', true, 'intent_id', v_intent.id, 'status', v_intent.status, 'updated', false);
    end if;

    if v_intent.status in ('failed', 'expired', 'unpaid') then
      update public.host_meeting_payment_intents
      set status = 'needs_review',
          mpesa_receipt = coalesce(v_receipt, mpesa_receipt),
          gateway_transaction_id = coalesce(v_receipt, gateway_transaction_id),
          gateway_response = 'Late M-Pesa success received after the intent was marked ' || v_intent.status || '; manual review required',
          verified_at = now()
      where id = v_intent.id and status in ('failed', 'expired', 'unpaid');
      get diagnostics v_updated = row_count;
      if v_updated > 0 then
        insert into public.audit_log (action, entity, entity_id, meta)
        values ('PAYMENT_NEEDS_REVIEW', 'host_meeting_payment_intents', v_intent.id::text,
                jsonb_build_object('provider', 'mpesa', 'receipt', v_receipt, 'previous_status', v_intent.status));
      end if;
      return jsonb_build_object('matched', true, 'intent_id', v_intent.id, 'status', 'needs_review', 'updated', v_updated > 0);
    end if;

    return jsonb_build_object('matched', true, 'intent_id', v_intent.id, 'status', v_intent.status, 'reason', 'ignored_status');
  end if;

  if v_intent.status = 'pending' then
    update public.host_meeting_payment_intents
    set status = 'failed',
        gateway_response = coalesce(nullif(v_desc, ''), 'M-Pesa payment failed')
    where id = v_intent.id and status = 'pending';
    get diagnostics v_updated = row_count;
    return jsonb_build_object('matched', true, 'intent_id', v_intent.id, 'status', 'failed', 'updated', v_updated > 0);
  end if;

  return jsonb_build_object('matched', true, 'intent_id', v_intent.id, 'status', v_intent.status, 'reason', 'ignored_failure');
end;
$function$;

create or replace function public.reconcile_stored_host_meeting_mpesa_callbacks(p_checkout_request_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_row record;
  v_items jsonb;
  v_amount numeric;
  v_receipt text;
  v_result jsonb := jsonb_build_object('matched', false, 'reason', 'no_stored_callback');
  v_code integer;
begin
  if p_checkout_request_id is null or btrim(p_checkout_request_id) = '' then
    return v_result;
  end if;

  for v_row in
    select payload
    from public.mpesa_callbacks
    where checkout_request_id = p_checkout_request_id
    order by received_at asc, id asc
  loop
    v_code := coalesce((v_row.payload -> 'Body' -> 'stkCallback' ->> 'ResultCode')::integer, -1);
    v_items := coalesce(v_row.payload -> 'Body' -> 'stkCallback' -> 'CallbackMetadata' -> 'Item', '[]'::jsonb);
    select (item ->> 'Value')::numeric into v_amount
    from jsonb_array_elements(v_items) item
    where item ->> 'Name' = 'Amount'
    limit 1;
    select item ->> 'Value' into v_receipt
    from jsonb_array_elements(v_items) item
    where item ->> 'Name' = 'MpesaReceiptNumber'
    limit 1;
    v_result := public.reconcile_host_meeting_mpesa_callback(
      p_checkout_request_id,
      v_code,
      v_amount,
      v_receipt,
      v_row.payload -> 'Body' -> 'stkCallback' ->> 'ResultDesc'
    );
  end loop;

  return v_result;
end;
$function$;

revoke all on function public.reconcile_host_meeting_mpesa_callback(text, integer, numeric, text, text) from public, anon, authenticated;
revoke all on function public.reconcile_stored_host_meeting_mpesa_callbacks(text) from public, anon, authenticated;
grant execute on function public.reconcile_host_meeting_mpesa_callback(text, integer, numeric, text, text) to service_role;
grant execute on function public.reconcile_stored_host_meeting_mpesa_callbacks(text) to service_role;

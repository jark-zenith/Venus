-- Support prepaid meeting durations in individual minutes while preserving the
-- existing hours columns as a six-decimal hour value for API compatibility.
-- Existing whole-hour records remain numerically unchanged.
ALTER TABLE public.host_meeting_payment_intents
  ALTER COLUMN hours TYPE numeric(10,6) USING hours::numeric(10,6);
ALTER TABLE public.host_meetings
  ALTER COLUMN billing_hours TYPE numeric(10,6) USING billing_hours::numeric(10,6);

ALTER TABLE public.host_meeting_payment_intents
  DROP CONSTRAINT IF EXISTS host_meeting_payment_intents_hours_check;
ALTER TABLE public.host_meeting_payment_intents
  ADD CONSTRAINT host_meeting_payment_intents_hours_check
  CHECK (hours IS NULL OR (hours > 0 AND hours <= 8));
ALTER TABLE public.host_meetings
  DROP CONSTRAINT IF EXISTS host_meetings_billing_hours_check;
ALTER TABLE public.host_meetings
  ADD CONSTRAINT host_meetings_billing_hours_check
  CHECK (billing_hours IS NULL OR (billing_hours > 0 AND billing_hours <= 8));

-- Index the meeting foreign keys used by payment, file and message lookups.
CREATE INDEX IF NOT EXISTS host_meeting_payment_intents_meeting_idx
  ON public.host_meeting_payment_intents (meeting_id);
CREATE INDEX IF NOT EXISTS host_meeting_files_participant_idx
  ON public.host_meeting_files (participant_id);
CREATE INDEX IF NOT EXISTS host_meeting_messages_participant_idx
  ON public.host_meeting_messages (participant_id);

-- Replace the integer-hours RPC with a numeric-hours signature. The Edge
-- Function validates integer minutes and supplies minutes / 60 rounded to six
-- decimals. The paid intent is still locked, checked and consumed atomically.
DROP FUNCTION IF EXISTS public.create_host_meeting(
  uuid, uuid, text, text, text, bytea, bytea, bytea, bytea,
  integer, text, text, text, boolean, text, boolean, text, integer
);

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
  p_hours numeric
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

REVOKE ALL ON FUNCTION public.create_host_meeting(
  uuid, uuid, text, text, text, bytea, bytea, bytea, bytea,
  integer, text, text, text, boolean, text, boolean, text, numeric
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_host_meeting(
  uuid, uuid, text, text, text, bytea, bytea, bytea, bytea,
  integer, text, text, text, boolean, text, boolean, text, numeric
) TO service_role;

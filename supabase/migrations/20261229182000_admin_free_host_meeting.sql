-- Grant unlimited free Host Meeting creation only to the designated Venus administrator.
-- The entitlement is checked against both admin membership and the verified auth email.
CREATE OR REPLACE FUNCTION public.create_host_meeting(
  p_intent_id uuid, p_user_id uuid, p_code text, p_title text, p_room_id text,
  p_password_salt bytea, p_password_hash bytea, p_host_key_salt bytea, p_host_key_hash bytea,
  p_capacity integer, p_atmosphere text, p_appearance text, p_branding text,
  p_lobby boolean, p_entry text, p_in_person boolean, p_plan text, p_hours numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_intent public.host_meeting_payment_intents%rowtype;
  v_meeting public.host_meetings%rowtype;
  v_amount_minor bigint;
  v_currency text;
BEGIN
  IF p_plan = 'none' THEN
    IF p_intent_id IS NOT NULL OR p_hours IS NOT NULL THEN
      RAISE EXCEPTION 'Free administrator meetings cannot include a payment intent or paid duration';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.admin_users AS a
      JOIN auth.users AS u ON u.id = a.user_id
      WHERE a.user_id = p_user_id AND lower(u.email) = 'jarkpruden@gmail.com'
    ) THEN
      RAISE EXCEPTION 'Free meeting hosting is restricted to the designated Venus administrator';
    END IF;
    v_amount_minor := 0;
    v_currency := 'USD';
  ELSIF p_plan IN ('prepaid', 'metered') THEN
    SELECT * INTO v_intent FROM public.host_meeting_payment_intents
    WHERE id = p_intent_id AND user_id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Meeting payment intent not found'; END IF;
    IF v_intent.meeting_id IS NOT NULL THEN RAISE EXCEPTION 'Meeting payment intent has already been used'; END IF;
    IF v_intent.expires_at <= now() AND v_intent.status <> 'paid' THEN RAISE EXCEPTION 'Meeting payment intent has expired'; END IF;
    IF v_intent.plan <> p_plan THEN RAISE EXCEPTION 'Meeting plan does not match the payment intent'; END IF;
    IF p_plan = 'prepaid' AND (v_intent.status <> 'paid' OR v_intent.hours IS DISTINCT FROM p_hours) THEN
      RAISE EXCEPTION 'Prepaid meeting payment has not been verified';
    END IF;
    IF p_plan = 'metered' AND (v_intent.status <> 'pending' OR v_intent.hours IS NOT NULL OR p_hours IS NOT NULL) THEN
      RAISE EXCEPTION 'Metered billing intent is not valid';
    END IF;
    v_amount_minor := v_intent.amount_minor;
    v_currency := v_intent.currency;
  ELSE
    RAISE EXCEPTION 'Unsupported meeting plan';
  END IF;

  INSERT INTO public.host_meetings (
    code, host_user_id, title, room_id, password_salt, password_hash,
    host_key_salt, host_key_hash, capacity, atmosphere, appearance,
    branding, lobby, entry, in_person, billing_plan, billing_hours,
    billing_amount_minor, billing_currency
  ) VALUES (
    p_code, p_user_id, p_title, p_room_id, p_password_salt, p_password_hash,
    p_host_key_salt, p_host_key_hash, p_capacity, p_atmosphere, p_appearance,
    p_branding, p_lobby, p_entry, p_in_person, p_plan, p_hours,
    v_amount_minor, v_currency
  ) RETURNING * INTO v_meeting;

  INSERT INTO public.host_meeting_participants (meeting_id, user_id, role, seat, display_name, state)
  VALUES (v_meeting.id, p_user_id, 'host', 0, 'Host', 'admitted');

  IF p_plan <> 'none' THEN
    UPDATE public.host_meeting_payment_intents
    SET meeting_id = v_meeting.id,
        status = CASE WHEN p_plan = 'prepaid' THEN 'consumed' ELSE 'pending' END,
        consumed_at = CASE WHEN p_plan = 'prepaid' THEN now() ELSE NULL END
    WHERE id = v_intent.id;
  END IF;
  RETURN to_jsonb(v_meeting);
END;
$function$;

REVOKE ALL ON FUNCTION public.create_host_meeting(
  uuid, uuid, text, text, text, bytea, bytea, bytea, bytea,
  integer, text, text, text, boolean, text, boolean, text, numeric
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_host_meeting(
  uuid, uuid, text, text, text, bytea, bytea, bytea, bytea,
  integer, text, text, text, boolean, text, boolean, text, numeric
) TO service_role;

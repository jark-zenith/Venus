-- Atomic M-Pesa application, Vault-backed reconcile cron, expiry to review,
-- and Host Meeting unpaid-invoice checks that treat awaiting_confirmation as in flight.
-- Do not edit earlier migrations.

alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments
  add constraint payments_status_check
  check (status in ('initiated', 'pending', 'awaiting_confirmation', 'succeeded', 'failed', 'cancelled', 'timeout', 'review_required'));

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
        and i.status in ('unpaid', 'failed', 'pending', 'awaiting_confirmation', 'needs_review', 'review_required')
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

create or replace function public.apply_mpesa_stk_callback(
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
  v_pay public.payments%rowtype;
  v_quote public.service_quote_payment_attempts%rowtype;
  v_movie public.movie_shop_payment_attempts%rowtype;
  v_movie_order public.movie_shop_orders%rowtype;
  v_shop public.shop_payment_attempts%rowtype;
  v_shop_order public.shop_orders%rowtype;
  v_receipt text := nullif(btrim(coalesce(p_receipt, '')), '');
  v_desc text := left(coalesce(p_result_desc, ''), 180);
  v_updated integer := 0;
  v_meeting jsonb;
begin
  if p_checkout_request_id is null or btrim(p_checkout_request_id) = '' then
    raise exception 'CheckoutRequestID is required';
  end if;

  select * into v_pay from public.payments where checkout_request_id = p_checkout_request_id for update;
  if found then
    if v_pay.status = 'succeeded' then
      return jsonb_build_object('ok', true, 'kind', 'contract', 'status', 'succeeded', 'idempotent', true);
    end if;
    if v_pay.status not in ('initiated', 'pending', 'awaiting_confirmation') then
      return jsonb_build_object('ok', true, 'kind', 'contract', 'status', v_pay.status, 'ignored', true);
    end if;
    if p_result_code = 0 then
      if v_receipt is null or p_amount is distinct from v_pay.amount_kes then
        update public.payments
        set status = 'review_required', result_code = 0, result_desc = 'amount or receipt mismatch: manual review'
        where id = v_pay.id;
        insert into public.audit_log (action, entity, entity_id, meta)
        values ('MPESA_MISMATCH', 'payments', v_pay.id::text, jsonb_build_object('expected', v_pay.amount_kes, 'received', p_amount));
        return jsonb_build_object('ok', true, 'kind', 'contract', 'status', 'review_required');
      end if;
      update public.payments
      set status = 'succeeded', mpesa_receipt = v_receipt, result_code = 0, result_desc = left(coalesce(p_result_desc, 'M-Pesa payment confirmed'), 200)
      where id = v_pay.id and status in ('initiated', 'pending', 'awaiting_confirmation');
      get diagnostics v_updated = row_count;
      if v_updated = 0 then
        raise exception 'Could not mark contract payment succeeded';
      end if;
      update public.contracts set status = 'active' where id = v_pay.contract_id and status = 'pending';
      insert into public.audit_log (action, entity, entity_id, meta)
      values ('PAYMENT_SUCCEEDED', 'payments', v_pay.id::text, jsonb_build_object('receipt', v_receipt));
      return jsonb_build_object('ok', true, 'kind', 'contract', 'status', 'succeeded');
    end if;
    update public.payments
    set status = case when p_result_code = 1032 then 'cancelled' when p_result_code = 1037 then 'timeout' else 'failed' end,
        result_code = p_result_code,
        result_desc = left(coalesce(p_result_desc, 'M-Pesa payment failed'), 200)
    where id = v_pay.id and status in ('initiated', 'pending', 'awaiting_confirmation');
    return jsonb_build_object('ok', true, 'kind', 'contract', 'status', 'failed');
  end if;

  select * into v_quote from public.service_quote_payment_attempts where checkout_request_id = p_checkout_request_id for update;
  if found and v_quote.provider = 'mpesa' then
    if v_quote.status = 'paid' then
      return jsonb_build_object('ok', true, 'kind', 'service_quote', 'status', 'paid', 'idempotent', true);
    end if;
    if v_quote.status not in ('pending', 'awaiting_confirmation') then
      return jsonb_build_object('ok', true, 'kind', 'service_quote', 'status', v_quote.status, 'ignored', true);
    end if;
    if p_result_code = 0 then
      if v_receipt is null or p_amount is distinct from v_quote.amount_kes then
        update public.service_quote_payment_attempts set status = 'review_required', gateway_response = 'M-Pesa amount or receipt mismatch; manual review required'
        where id = v_quote.id;
        update public.service_quote_installments set status = 'review_required' where id = v_quote.installment_id and status <> 'paid';
        insert into public.audit_log (action, entity, entity_id, meta)
        values ('MPESA_MISMATCH', 'service_quote_payment_attempts', v_quote.id::text, jsonb_build_object('expected', v_quote.amount_kes, 'received', p_amount));
        return jsonb_build_object('ok', true, 'kind', 'service_quote', 'status', 'review_required');
      end if;
      update public.service_quote_installments
      set status = 'paid', paid_at = now()
      where id = v_quote.installment_id and status in ('pending', 'paid') and paystack_reference = v_quote.reference;
      update public.service_quote_payment_attempts
      set status = 'paid', receipt_number = v_receipt, channel = 'mpesa', paid_at = now(),
          gateway_response = coalesce(nullif(v_desc, ''), 'M-Pesa payment confirmed')
      where id = v_quote.id and status in ('pending', 'awaiting_confirmation');
      get diagnostics v_updated = row_count;
      if v_updated = 0 then
        raise exception 'Could not mark quote payment paid';
      end if;
      insert into public.audit_log (action, entity, entity_id, meta)
      values ('PAYMENT_SUCCEEDED', 'service_quote_payment_attempts', v_quote.id::text, jsonb_build_object('provider', 'mpesa', 'receipt', v_receipt));
      return jsonb_build_object('ok', true, 'kind', 'service_quote', 'status', 'paid');
    end if;
    update public.service_quote_payment_attempts
    set status = 'failed', gateway_response = coalesce(nullif(v_desc, ''), 'M-Pesa payment failed')
    where id = v_quote.id and status in ('pending', 'awaiting_confirmation');
    update public.service_quote_installments
    set status = 'failed'
    where id = v_quote.installment_id and status = 'pending' and paystack_reference = v_quote.reference;
    return jsonb_build_object('ok', true, 'kind', 'service_quote', 'status', 'failed');
  end if;

  select * into v_movie from public.movie_shop_payment_attempts where checkout_request_id = p_checkout_request_id for update;
  if found and v_movie.provider = 'mpesa' then
    if v_movie.status = 'paid' then
      return jsonb_build_object('ok', true, 'kind', 'movie_shop', 'status', 'paid', 'idempotent', true);
    end if;
    if v_movie.status not in ('pending', 'awaiting_confirmation') then
      return jsonb_build_object('ok', true, 'kind', 'movie_shop', 'status', v_movie.status, 'ignored', true);
    end if;
    select * into v_movie_order from public.movie_shop_orders where id = v_movie.order_id for update;
    if not found or v_movie_order.test_mode or v_movie_order.status <> 'pending' then
      return jsonb_build_object('ok', true, 'kind', 'movie_shop', 'status', coalesce(v_movie_order.status, 'missing'), 'ignored', true);
    end if;
    if p_result_code = 0 then
      if v_receipt is null or p_amount is distinct from v_movie.amount_kes or p_amount is distinct from v_movie_order.amount_kes then
        update public.movie_shop_payment_attempts set status = 'review_required', gateway_response = 'M-Pesa amount or receipt mismatch; manual review required' where id = v_movie.id;
        update public.movie_shop_orders set status = 'review_required' where id = v_movie_order.id and status = 'pending';
        insert into public.audit_log (action, entity, entity_id, meta)
        values ('MPESA_MISMATCH', 'movie_shop_payment_attempts', v_movie.id::text, jsonb_build_object('expected', v_movie.amount_kes, 'received', p_amount));
        return jsonb_build_object('ok', true, 'kind', 'movie_shop', 'status', 'review_required');
      end if;
      update public.movie_shop_payment_attempts
      set status = 'paid', receipt_number = v_receipt, channel = 'mpesa', paid_at = now(),
          gateway_response = coalesce(nullif(v_desc, ''), 'M-Pesa payment confirmed')
      where id = v_movie.id and status in ('pending', 'awaiting_confirmation');
      update public.movie_shop_orders
      set status = 'paid', paid_at = now(), fulfillment_status = 'awaiting_delivery'
      where id = v_movie_order.id and status = 'pending' and test_mode = false;
      get diagnostics v_updated = row_count;
      if v_updated = 0 then
        raise exception 'Could not mark movie order paid';
      end if;
      insert into public.audit_log (action, entity, entity_id, meta)
      values ('PAYMENT_SUCCEEDED', 'movie_shop_payment_attempts', v_movie.id::text, jsonb_build_object('provider', 'mpesa', 'receipt', v_receipt));
      return jsonb_build_object('ok', true, 'kind', 'movie_shop', 'status', 'paid');
    end if;
    update public.movie_shop_payment_attempts set status = 'failed', gateway_response = coalesce(nullif(v_desc, ''), 'M-Pesa payment failed')
    where id = v_movie.id and status in ('pending', 'awaiting_confirmation');
    update public.movie_shop_orders set status = 'failed' where id = v_movie_order.id and status = 'pending';
    return jsonb_build_object('ok', true, 'kind', 'movie_shop', 'status', 'failed');
  end if;

  select * into v_shop from public.shop_payment_attempts where checkout_request_id = p_checkout_request_id for update;
  if found and v_shop.provider = 'mpesa' then
    if v_shop.status = 'paid' then
      return jsonb_build_object('ok', true, 'kind', 'shop', 'status', 'paid', 'idempotent', true);
    end if;
    if v_shop.status not in ('pending', 'awaiting_confirmation') then
      return jsonb_build_object('ok', true, 'kind', 'shop', 'status', v_shop.status, 'ignored', true);
    end if;
    select * into v_shop_order from public.shop_orders where id = v_shop.order_id for update;
    if not found or v_shop_order.status <> 'pending' then
      return jsonb_build_object('ok', true, 'kind', 'shop', 'status', coalesce(v_shop_order.status, 'missing'), 'ignored', true);
    end if;
    if p_result_code = 0 then
      if v_receipt is null or p_amount is distinct from v_shop.amount_kes or p_amount is distinct from v_shop_order.amount_kes then
        update public.shop_payment_attempts set status = 'review_required', gateway_response = 'M-Pesa amount or receipt mismatch; manual review required' where id = v_shop.id;
        update public.shop_orders set status = 'review_required' where id = v_shop_order.id and status = 'pending';
        insert into public.audit_log (action, entity, entity_id, meta)
        values ('MPESA_MISMATCH', 'shop_payment_attempts', v_shop.id::text, jsonb_build_object('expected', v_shop.amount_kes, 'received', p_amount));
        return jsonb_build_object('ok', true, 'kind', 'shop', 'status', 'review_required');
      end if;
      update public.shop_payment_attempts
      set status = 'paid', receipt_number = v_receipt, paid_at = now(),
          gateway_response = coalesce(nullif(v_desc, ''), 'M-Pesa payment confirmed')
      where id = v_shop.id and status in ('pending', 'awaiting_confirmation');
      update public.shop_orders
      set status = 'paid', paid_at = now(), fulfillment_status = 'pending_stock_confirmation', updated_at = now()
      where id = v_shop_order.id and status = 'pending';
      get diagnostics v_updated = row_count;
      if v_updated = 0 then
        raise exception 'Could not mark shop order paid';
      end if;
      insert into public.audit_log (action, entity, entity_id, meta)
      values ('PAYMENT_SUCCEEDED', 'shop_payment_attempts', v_shop.id::text, jsonb_build_object('provider', 'mpesa', 'receipt', v_receipt));
      return jsonb_build_object('ok', true, 'kind', 'shop', 'status', 'paid');
    end if;
    update public.shop_payment_attempts set status = 'failed', gateway_response = coalesce(nullif(v_desc, ''), 'M-Pesa payment failed')
    where id = v_shop.id and status in ('pending', 'awaiting_confirmation');
    update public.shop_orders set status = 'failed', updated_at = now() where id = v_shop_order.id and status = 'pending';
    return jsonb_build_object('ok', true, 'kind', 'shop', 'status', 'failed');
  end if;

  v_meeting := public.reconcile_host_meeting_mpesa_callback(p_checkout_request_id, p_result_code, p_amount, p_receipt, p_result_desc);
  if coalesce((v_meeting ->> 'matched')::boolean, false) is not true then
    raise exception 'No saved M-Pesa payment matched CheckoutRequestID';
  end if;
  return jsonb_build_object('ok', true, 'kind', 'host_meeting', 'result', v_meeting);
end;
$function$;

revoke all on function public.apply_mpesa_stk_callback(text, integer, numeric, text, text) from public, anon, authenticated;
grant execute on function public.apply_mpesa_stk_callback(text, integer, numeric, text, text) to service_role;

create or replace function public.expire_mpesa_confirmation(p_checkout_request_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_queue public.mpesa_confirmation_queue%rowtype;
  v_reason text := 'Daraja confirmation was not received within 24 hours; manual review required';
begin
  select * into v_queue from public.mpesa_confirmation_queue
  where checkout_request_id = p_checkout_request_id
  for update;
  if not found then
    raise exception 'M-Pesa confirmation queue row not found';
  end if;
  if v_queue.status <> 'awaiting_confirmation' then
    return jsonb_build_object('ok', true, 'status', v_queue.status, 'idempotent', true);
  end if;

  update public.payments
  set status = 'review_required', result_desc = v_reason
  where checkout_request_id = p_checkout_request_id
    and status in ('initiated', 'pending', 'awaiting_confirmation');

  update public.service_quote_payment_attempts
  set status = 'review_required', gateway_response = v_reason
  where checkout_request_id = p_checkout_request_id
    and status in ('pending', 'awaiting_confirmation');
  update public.service_quote_installments i
  set status = 'review_required'
  from public.service_quote_payment_attempts a
  where a.checkout_request_id = p_checkout_request_id
    and i.id = a.installment_id
    and i.status <> 'paid';

  update public.movie_shop_payment_attempts
  set status = 'review_required', gateway_response = v_reason
  where checkout_request_id = p_checkout_request_id
    and status in ('pending', 'awaiting_confirmation');
  update public.movie_shop_orders o
  set status = 'review_required'
  from public.movie_shop_payment_attempts a
  where a.checkout_request_id = p_checkout_request_id
    and o.id = a.order_id
    and o.status = 'pending';

  update public.shop_payment_attempts
  set status = 'review_required', gateway_response = v_reason
  where checkout_request_id = p_checkout_request_id
    and status in ('pending', 'awaiting_confirmation');
  update public.shop_orders o
  set status = 'review_required', updated_at = now()
  from public.shop_payment_attempts a
  where a.checkout_request_id = p_checkout_request_id
    and o.id = a.order_id
    and o.status = 'pending';

  update public.host_meeting_payment_intents
  set status = 'review_required', gateway_response = v_reason
  where checkout_request_id = p_checkout_request_id
    and status in ('pending', 'awaiting_confirmation');

  update public.mpesa_confirmation_queue
  set status = 'expired', last_error = v_reason, updated_at = now()
  where checkout_request_id = p_checkout_request_id;

  insert into public.audit_log (action, entity, entity_id, meta)
  values ('MPESA_CONFIRMATION_EXPIRED', 'mpesa_confirmation_queue', p_checkout_request_id, jsonb_build_object('reason', v_reason));

  return jsonb_build_object('ok', true, 'status', 'expired');
end;
$function$;

revoke all on function public.expire_mpesa_confirmation(text) from public, anon, authenticated;
grant execute on function public.expire_mpesa_confirmation(text) to service_role;

create or replace function public.invoke_mpesa_reconcile()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_token text;
begin
  begin
    select decrypted_secret into v_token
    from vault.decrypted_secrets
    where name = 'mpesa_reconcile_token'
    limit 1;
  exception when others then
    raise notice 'Could not read mpesa_reconcile_token from Supabase Vault: %', sqlerrm;
    return;
  end;

  if v_token is null or btrim(v_token) = '' then
    raise notice 'mpesa_reconcile_token is missing from Supabase Vault; skipping mpesa-reconcile cron call';
    return;
  end if;

  perform net.http_post(
    url := 'https://xfaiafiftivdekhuqwnz.supabase.co/functions/v1/mpesa-reconcile',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_token
    ),
    body := '{}'::jsonb
  );
end;
$function$;

revoke all on function public.invoke_mpesa_reconcile() from public, anon, authenticated;
grant execute on function public.invoke_mpesa_reconcile() to service_role;

create or replace function public.get_my_payments()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(jsonb_agg(payment order by created_at desc, source), '[]'::jsonb)
  from (
    select a.created_at, 'service_quote'::text as source, jsonb_build_object(
      'source', 'service_quote',
      'reference', a.reference,
      'description', private.service_label(qr.service) || ' - ' || initcap(i.stage)
        || ' (' || trim(to_char(i.percentage, 'FM990')) || '%)',
      'amount_kes', a.amount_kes, 'currency', a.currency, 'status', a.status,
      'channel', a.channel, 'receipt_number', a.receipt_number, 'paid_at', a.paid_at,
      'created_at', a.created_at, 'order_number', co.order_number, 'request_id', qr.id,
      'test_mode', false, 'refunded_kes', coalesce((
        select sum(r.amount_kes) from public.payment_refunds r where r.payment_reference = a.reference
      ), 0)
    ) as payment
    from public.service_quote_payment_attempts a
    join public.service_quote_installments i on i.id = a.installment_id
    join public.service_quotes sq on sq.id = i.service_quote_id
    join public.quote_requests qr on qr.id = sq.quote_request_id
    left join public.customer_orders co on co.id = qr.order_id
    where qr.user_id = (select auth.uid())

    union all

    select o.created_at, 'movie_shop'::text, jsonb_build_object(
      'source', 'movie_shop', 'reference', o.payment_reference,
      'description', 'Movie Shop - ' || o.product_title,
      'amount_kes', o.amount_kes, 'currency', o.currency,
      'status', case
        when exists (
          select 1 from public.movie_shop_payment_attempts a
          where a.order_id = o.id and a.status = 'awaiting_confirmation'
        ) then 'awaiting_confirmation'
        else o.status
      end,
      'channel', ma.channel, 'receipt_number', ma.receipt_number,
      'paid_at', o.paid_at, 'created_at', o.created_at, 'order_number', null,
      'request_id', null, 'test_mode', o.test_mode,
      'fulfillment_status', o.fulfillment_status,
      'refunded_kes', coalesce((
        select sum(r.amount_kes) from public.payment_refunds r where r.movie_order_id = o.id
      ), 0)
    )
    from public.movie_shop_orders o
    left join lateral (
      select a.channel, a.receipt_number
      from public.movie_shop_payment_attempts a
      where a.order_id = o.id and a.status = 'paid'
      order by a.paid_at desc nulls last, a.created_at desc
      limit 1
    ) ma on true
    where o.user_id = (select auth.uid()) and o.payment_reference is not null

    union all

    select o.created_at, 'electronics_shop'::text, jsonb_build_object(
      'source', 'electronics_shop',
      'reference', coalesce(a.reference, o.payment_reference),
      'description', 'Venus Shop - ' || o.product_title || ' × ' || o.quantity::text,
      'amount_kes', coalesce(a.amount_kes, o.amount_kes),
      'currency', 'KES',
      'status', case when a.status = 'awaiting_confirmation' then 'awaiting_confirmation' else o.status end,
      'channel', a.provider,
      'receipt_number', a.receipt_number,
      'paid_at', coalesce(a.paid_at, o.paid_at),
      'created_at', o.created_at,
      'order_number', null,
      'request_id', o.id,
      'test_mode', o.test_mode,
      'fulfillment_status', o.fulfillment_status,
      'refunded_kes', 0
    )
    from public.shop_orders o
    left join lateral (
      select p.reference, p.amount_kes, p.provider, p.receipt_number, p.paid_at, p.status
      from public.shop_payment_attempts p
      where p.order_id = o.id
      order by case when p.status = 'paid' then 0 else 1 end,
        p.paid_at desc nulls last, p.created_at desc
      limit 1
    ) a on true
    where o.user_id = (select auth.uid()) and o.payment_reference is not null

    union all

    select i.created_at, 'meeting'::text, jsonb_build_object(
      'source', 'meeting',
      'reference', i.reference,
      'description', 'Host meeting - ' || initcap(i.plan)
        || case when i.hours is not null then ' (' || trim(to_char(i.hours, 'FM990.99')) || ' hours)' else '' end,
      'amount_kes', i.amount_kes,
      'currency', i.currency,
      'status', case when i.status in ('paid', 'consumed') and i.verified_at is not null then 'paid' else i.status end,
      'channel', i.provider,
      'receipt_number', i.mpesa_receipt,
      'paid_at', i.verified_at,
      'created_at', i.created_at,
      'order_number', null,
      'request_id', i.meeting_id,
      'test_mode', false,
      'refunded_kes', 0
    )
    from public.host_meeting_payment_intents i
    where i.user_id = (select auth.uid()) and i.amount_kes is not null

    union all

    select p.created_at, 'contract_payment'::text, jsonb_build_object(
      'source', 'contract_payment',
      'reference', coalesce(p.mpesa_receipt, p.checkout_request_id, p.merchant_request_id, p.id::text),
      'description', 'Contract payment',
      'amount_kes', p.amount_kes,
      'currency', 'KES',
      'status', case when p.status = 'succeeded' then 'paid' else p.status end,
      'channel', p.provider,
      'receipt_number', p.mpesa_receipt,
      'paid_at', case when p.status = 'succeeded' then p.updated_at else null end,
      'created_at', p.created_at,
      'order_number', null,
      'request_id', p.contract_id,
      'test_mode', false,
      'refunded_kes', 0
    )
    from public.payments p
    where p.payer_id = (select auth.uid())
  ) customer_payments;
$function$;

revoke all on function public.get_my_payments() from public, anon;
grant execute on function public.get_my_payments() to authenticated;

do $cron$
begin
  execute 'create extension if not exists pg_cron';
  execute 'create extension if not exists pg_net';
  begin
    perform cron.unschedule('venus-mpesa-reconcile');
  exception when others then
    null;
  end;
  perform cron.schedule(
    'venus-mpesa-reconcile',
    '* * * * *',
    $job$ select public.invoke_mpesa_reconcile(); $job$
  );
exception when others then
  raise notice 'pg_cron M-Pesa reconcile schedule was not installed: %', sqlerrm;
end
$cron$;

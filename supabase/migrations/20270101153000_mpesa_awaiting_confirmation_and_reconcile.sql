-- Persist successful M-Pesa callbacks that Daraja has not yet confirmed,
-- and allow those payments to be marked awaiting confirmation until a later
-- STK Query succeeds. Backend-only: RLS on, no client policies.

alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments
  add constraint payments_status_check
  check (status in ('initiated', 'pending', 'awaiting_confirmation', 'succeeded', 'failed', 'cancelled', 'timeout'));

alter table public.service_quote_payment_attempts drop constraint if exists service_quote_payment_attempts_status_check;
alter table public.service_quote_payment_attempts
  add constraint service_quote_payment_attempts_status_check
  check (status in ('pending', 'awaiting_confirmation', 'paid', 'failed', 'abandoned', 'review_required'));

alter table public.movie_shop_payment_attempts drop constraint if exists movie_shop_payment_attempts_status_check;
alter table public.movie_shop_payment_attempts
  add constraint movie_shop_payment_attempts_status_check
  check (status in ('pending', 'awaiting_confirmation', 'paid', 'failed', 'abandoned', 'review_required'));

alter table public.shop_payment_attempts drop constraint if exists shop_payment_attempts_status_check;
alter table public.shop_payment_attempts
  add constraint shop_payment_attempts_status_check
  check (status in ('pending', 'awaiting_confirmation', 'paid', 'failed', 'review_required'));

alter table public.host_meeting_payment_intents drop constraint if exists host_meeting_payment_intents_status_check;
alter table public.host_meeting_payment_intents
  add constraint host_meeting_payment_intents_status_check
  check (status in (
    'pending', 'awaiting_confirmation', 'paid', 'failed', 'review_required', 'expired', 'consumed',
    'unpaid', 'needs_review'
  ));

create table if not exists public.mpesa_confirmation_queue (
  checkout_request_id text primary key,
  result_code integer,
  amount_kes numeric,
  receipt text,
  result_desc text,
  payload jsonb not null,
  status text not null default 'awaiting_confirmation'
    check (status in ('awaiting_confirmation', 'applied', 'failed', 'expired', 'review_required')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  next_attempt_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists mpesa_confirmation_queue_due_idx
  on public.mpesa_confirmation_queue (status, next_attempt_at)
  where status = 'awaiting_confirmation';

alter table public.mpesa_confirmation_queue enable row level security;
revoke all on table public.mpesa_confirmation_queue from public, anon, authenticated;
grant select, insert, update on table public.mpesa_confirmation_queue to service_role;

comment on table public.mpesa_confirmation_queue is
  'Backend-only M-Pesa callbacks waiting for Daraja STK Query confirmation before a payment is marked paid.';

-- Host Meeting paid updates must also accept a payment that was waiting for Daraja.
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

    if v_intent.status in ('pending', 'awaiting_confirmation') then
      update public.host_meeting_payment_intents
      set status = 'paid',
          mpesa_receipt = v_receipt,
          gateway_transaction_id = v_receipt,
          gateway_response = coalesce(nullif(v_desc, ''), 'M-Pesa payment confirmed'),
          verified_at = now()
      where id = v_intent.id and status in ('pending', 'awaiting_confirmation');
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

  if v_intent.status in ('pending', 'awaiting_confirmation') then
    update public.host_meeting_payment_intents
    set status = 'failed',
        gateway_response = coalesce(nullif(v_desc, ''), 'M-Pesa payment failed')
    where id = v_intent.id and status in ('pending', 'awaiting_confirmation');
    get diagnostics v_updated = row_count;
    return jsonb_build_object('matched', true, 'intent_id', v_intent.id, 'status', 'failed', 'updated', v_updated > 0);
  end if;

  return jsonb_build_object('matched', true, 'intent_id', v_intent.id, 'status', v_intent.status, 'reason', 'ignored_failure');
end;
$function$;

revoke all on function public.reconcile_host_meeting_mpesa_callback(text, integer, numeric, text, text) from public, anon, authenticated;
grant execute on function public.reconcile_host_meeting_mpesa_callback(text, integer, numeric, text, text) to service_role;

-- Best-effort schedule. PGlite tests and projects without pg_cron/pg_net skip this.
do $cron$
begin
  execute 'create extension if not exists pg_cron';
  execute 'create extension if not exists pg_net';
  perform cron.schedule(
    'venus-mpesa-reconcile',
    '* * * * *',
    $job$
      select net.http_post(
        url := 'https://xfaiafiftivdekhuqwnz.supabase.co/functions/v1/mpesa-reconcile',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || coalesce(current_setting('app.settings.mpesa_reconcile_token', true), '')
        ),
        body := '{}'::jsonb
      );
    $job$
  );
exception when others then
  raise notice 'pg_cron M-Pesa reconcile schedule was not installed: %', sqlerrm;
end
$cron$;

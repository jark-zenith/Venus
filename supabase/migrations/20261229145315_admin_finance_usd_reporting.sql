-- Store a transaction-time USD snapshot alongside each original KES amount.
-- The original currency and provider amount remain unchanged for reconciliation.
CREATE TABLE IF NOT EXISTS public.admin_finance_fx_rates (
  fx_date date PRIMARY KEY,
  usd_kes_rate numeric(18,8) NOT NULL CHECK (usd_kes_rate > 0),
  provider text NOT NULL DEFAULT 'frankfurter',
  fetched_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.admin_finance_fx_rates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_finance_fx_rates FROM anon, authenticated, public;
GRANT ALL ON TABLE public.admin_finance_fx_rates TO service_role;

ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS amount_usd numeric(18,2);
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS fx_rate numeric(18,8);
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS fx_date date;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS fx_status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.service_quote_payment_attempts ADD COLUMN IF NOT EXISTS amount_usd numeric(18,2);
ALTER TABLE public.service_quote_payment_attempts ADD COLUMN IF NOT EXISTS fx_rate numeric(18,8);
ALTER TABLE public.service_quote_payment_attempts ADD COLUMN IF NOT EXISTS fx_date date;
ALTER TABLE public.service_quote_payment_attempts ADD COLUMN IF NOT EXISTS fx_status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.movie_shop_payment_attempts ADD COLUMN IF NOT EXISTS amount_usd numeric(18,2);
ALTER TABLE public.movie_shop_payment_attempts ADD COLUMN IF NOT EXISTS fx_rate numeric(18,8);
ALTER TABLE public.movie_shop_payment_attempts ADD COLUMN IF NOT EXISTS fx_date date;
ALTER TABLE public.movie_shop_payment_attempts ADD COLUMN IF NOT EXISTS fx_status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.shop_payment_attempts ADD COLUMN IF NOT EXISTS amount_usd numeric(18,2);
ALTER TABLE public.shop_payment_attempts ADD COLUMN IF NOT EXISTS fx_rate numeric(18,8);
ALTER TABLE public.shop_payment_attempts ADD COLUMN IF NOT EXISTS fx_date date;
ALTER TABLE public.shop_payment_attempts ADD COLUMN IF NOT EXISTS fx_status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.host_meeting_payment_intents ADD COLUMN IF NOT EXISTS amount_usd numeric(18,2);
ALTER TABLE public.host_meeting_payment_intents ADD COLUMN IF NOT EXISTS fx_status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.payment_refunds ADD COLUMN IF NOT EXISTS amount_usd numeric(18,2);
ALTER TABLE public.payment_refunds ADD COLUMN IF NOT EXISTS fx_rate numeric(18,8);
ALTER TABLE public.payment_refunds ADD COLUMN IF NOT EXISTS fx_date date;
ALTER TABLE public.payment_refunds ADD COLUMN IF NOT EXISTS fx_status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.admin_finance_expenses ADD COLUMN IF NOT EXISTS amount_usd numeric(18,2);
ALTER TABLE public.admin_finance_expenses ADD COLUMN IF NOT EXISTS fx_rate numeric(18,8);
ALTER TABLE public.admin_finance_expenses ADD COLUMN IF NOT EXISTS fx_date date;
ALTER TABLE public.admin_finance_expenses ADD COLUMN IF NOT EXISTS fx_status text NOT NULL DEFAULT 'pending';

-- Preserve an FX snapshot already verified by Host Meeting before this migration.
INSERT INTO public.admin_finance_fx_rates (fx_date, usd_kes_rate, provider)
SELECT fx_date, max(fx_rate), 'host_meeting_snapshot'
FROM public.host_meeting_payment_intents
WHERE fx_date IS NOT NULL AND fx_rate > 0
GROUP BY fx_date
ON CONFLICT (fx_date) DO NOTHING;

CREATE OR REPLACE VIEW private.admin_finance_ledger AS
SELECT
  'contract_payment'::text AS source,
  p.id::text AS source_id,
  'payment'::text AS transaction_type,
  'Contract payment'::text AS description,
  p.provider::text AS provider,
  coalesce(p.mpesa_receipt, p.checkout_request_id, p.merchant_request_id, p.id::text) AS reference,
  p.status::text AS status,
  p.amount_kes::bigint AS amount_kes,
  CASE WHEN p.status = 'succeeded' THEN p.updated_at ELSE p.created_at END AS occurred_at,
  (p.status = 'succeeded') AS is_confirmed, p.amount_usd::numeric AS amount_usd, p.fx_rate::numeric AS fx_rate, p.fx_date::date AS fx_date, p.fx_status::text AS fx_status
FROM public.payments p
UNION ALL
SELECT
  'service_quote'::text, a.id::text, 'payment'::text, 'Service quote payment'::text,
  a.provider::text, coalesce(a.receipt_number, a.reference, a.checkout_request_id, a.merchant_request_id, a.id::text),
  a.status::text, a.amount_kes::bigint,
  coalesce(a.paid_at, a.created_at),
  (a.status = 'paid' AND a.paid_at IS NOT NULL), a.amount_usd::numeric, a.fx_rate::numeric, a.fx_date::date, a.fx_status::text
FROM public.service_quote_payment_attempts a
UNION ALL
SELECT
  'movie_shop'::text, a.id::text, 'payment'::text, ('Movie Shop — ' || o.product_title)::text,
  a.provider::text, coalesce(a.receipt_number, a.reference, a.checkout_request_id, a.merchant_request_id, a.id::text),
  a.status::text, a.amount_kes::bigint,
  coalesce(a.paid_at, o.paid_at, a.created_at),
  (a.status = 'paid' AND a.paid_at IS NOT NULL AND o.status = 'paid'), a.amount_usd::numeric, a.fx_rate::numeric, a.fx_date::date, a.fx_status::text
FROM public.movie_shop_payment_attempts a
JOIN public.movie_shop_orders o ON o.id = a.order_id
WHERE NOT o.test_mode
UNION ALL
SELECT
  'electronics_shop'::text, a.id::text, 'payment'::text, ('Venus Shop — ' || o.product_title)::text,
  a.provider::text, coalesce(a.receipt_number, a.reference, a.checkout_request_id, a.merchant_request_id, a.id::text),
  a.status::text, a.amount_kes::bigint,
  coalesce(a.paid_at, o.paid_at, a.created_at),
  (a.status = 'paid' AND a.paid_at IS NOT NULL AND o.status = 'paid'), a.amount_usd::numeric, a.fx_rate::numeric, a.fx_date::date, a.fx_status::text
FROM public.shop_payment_attempts a
JOIN public.shop_orders o ON o.id = a.order_id
WHERE NOT o.test_mode
UNION ALL
SELECT
  'meeting'::text, i.id::text, 'payment'::text, ('Host meeting — ' || i.plan)::text,
  i.provider::text, coalesce(i.mpesa_receipt, i.gateway_transaction_id, i.reference),
  i.status::text, i.amount_kes::bigint,
  coalesce(i.verified_at, i.created_at),
  (i.status IN ('paid', 'consumed') AND i.verified_at IS NOT NULL), i.amount_usd::numeric, i.fx_rate::numeric, i.fx_date::date, i.fx_status::text
FROM public.host_meeting_payment_intents i
WHERE i.amount_kes IS NOT NULL
UNION ALL
SELECT
  'refund'::text, r.id::text, 'refund'::text, ('Refund — ' || r.source)::text,
  'refund'::text, coalesce(r.provider_reference, r.payment_reference),
  'refunded'::text, -r.amount_kes::bigint, r.refunded_at, true, -r.amount_usd::numeric, r.fx_rate::numeric, r.fx_date::date, r.fx_status::text
FROM public.payment_refunds r
UNION ALL
SELECT
  'expense'::text, e.id::text, 'expense'::text, (e.category || ' — ' || e.description)::text,
  'manual'::text, e.reference, 'recorded'::text, -e.amount_kes::bigint,
  (e.expense_date::timestamp AT TIME ZONE 'Africa/Nairobi'), true, -e.amount_usd::numeric, e.fx_rate::numeric, e.fx_date::date, e.fx_status::text
FROM public.admin_finance_expenses e;


REVOKE ALL ON TABLE private.admin_finance_ledger FROM anon, authenticated, public;

CREATE OR REPLACE FUNCTION private.capture_finance_usd_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_row jsonb := to_jsonb(NEW);
  v_status text := coalesce(v_row->>'status','');
  v_date date;
  v_rate numeric(18,8);
  v_kes numeric;
  v_usd numeric;
  v_currency text := upper(coalesce(v_row->>'currency','KES'));
  v_minor numeric;
BEGIN
  IF TG_TABLE_NAME = 'admin_finance_expenses' THEN
    v_date := (v_row->>'expense_date')::date;
    SELECT r.usd_kes_rate, r.fx_date INTO v_rate, v_date
    FROM public.admin_finance_fx_rates r
    WHERE r.fx_date <= (v_row->>'expense_date')::date
    ORDER BY r.fx_date DESC LIMIT 1;
    v_kes := nullif(v_row->>'amount_kes','')::numeric;
    IF v_rate IS NOT NULL AND v_kes IS NOT NULL THEN
      v_row := v_row || jsonb_build_object('amount_usd', round(v_kes / v_rate, 2), 'fx_rate', v_rate, 'fx_date', v_date, 'fx_status', 'converted');
    ELSE
      v_row := v_row || jsonb_build_object('fx_status', 'missing_rate');
    END IF;
  ELSIF TG_TABLE_NAME = 'payment_refunds' THEN
    SELECT l.fx_rate, l.fx_date INTO v_rate, v_date
    FROM private.admin_finance_ledger l
    WHERE l.transaction_type = 'payment'
      AND l.reference = (v_row->>'payment_reference')
      AND l.fx_rate IS NOT NULL
    ORDER BY l.occurred_at DESC LIMIT 1;
    v_kes := nullif(v_row->>'amount_kes','')::numeric;
    IF v_rate IS NOT NULL AND v_kes IS NOT NULL THEN
      v_row := v_row || jsonb_build_object('amount_usd', round(v_kes / v_rate, 2), 'fx_rate', v_rate, 'fx_date', v_date, 'fx_status', 'inherited_payment_rate');
    ELSE
      v_row := v_row || jsonb_build_object('fx_status', 'missing_original_rate');
    END IF;
  ELSE
    IF (TG_TABLE_NAME = 'payments' AND v_status <> 'succeeded')
      OR (TG_TABLE_NAME <> 'payments' AND TG_TABLE_NAME <> 'host_meeting_payment_intents' AND v_status <> 'paid')
      OR (TG_TABLE_NAME = 'host_meeting_payment_intents' AND v_status NOT IN ('paid','consumed')) THEN
      RETURN NEW;
    END IF;
    IF TG_TABLE_NAME = 'host_meeting_payment_intents' AND v_currency = 'USD' THEN
      v_minor := nullif(v_row->>'amount_minor','')::numeric;
      IF v_minor IS NOT NULL THEN
        v_usd := round(v_minor / 100, 2);
        v_row := v_row || jsonb_build_object('amount_usd', v_usd, 'fx_status', 'provider_usd');
      END IF;
    ELSE
      IF TG_TABLE_NAME = 'payments' THEN
        v_date := current_date;
      ELSE
        v_date := coalesce(nullif(v_row->>'paid_at','')::timestamptz::date, nullif(v_row->>'verified_at','')::timestamptz::date, current_date);
      END IF;
      v_rate := NULL;
      SELECT r.usd_kes_rate, r.fx_date INTO v_rate, v_date
      FROM public.admin_finance_fx_rates r
      WHERE r.fx_date <= v_date AND r.fx_date >= v_date - 4
      ORDER BY r.fx_date DESC, r.fetched_at DESC LIMIT 1;
      IF v_rate IS NULL OR v_rate <= 0 THEN
        v_rate := nullif(v_row->>'fx_rate','')::numeric;
        v_date := coalesce(nullif(v_row->>'fx_date','')::date, v_date);
      END IF;
      v_kes := nullif(v_row->>'amount_kes','')::numeric;
      IF v_rate IS NOT NULL AND v_kes IS NOT NULL THEN
        v_row := v_row || jsonb_build_object('amount_usd', round(v_kes / v_rate, 2), 'fx_rate', v_rate, 'fx_date', v_date, 'fx_status', 'converted');
      ELSE
        v_row := v_row || jsonb_build_object('fx_status', 'missing_rate');
      END IF;
    END IF;
  END IF;
  NEW := jsonb_populate_record(NEW, v_row);
  RETURN NEW;
END;
$function$;


DROP TRIGGER IF EXISTS finance_usd_snapshot ON public.payments;
CREATE TRIGGER finance_usd_snapshot BEFORE INSERT OR UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION private.capture_finance_usd_snapshot();
DROP TRIGGER IF EXISTS finance_usd_snapshot ON public.service_quote_payment_attempts;
CREATE TRIGGER finance_usd_snapshot BEFORE INSERT OR UPDATE ON public.service_quote_payment_attempts FOR EACH ROW EXECUTE FUNCTION private.capture_finance_usd_snapshot();
DROP TRIGGER IF EXISTS finance_usd_snapshot ON public.movie_shop_payment_attempts;
CREATE TRIGGER finance_usd_snapshot BEFORE INSERT OR UPDATE ON public.movie_shop_payment_attempts FOR EACH ROW EXECUTE FUNCTION private.capture_finance_usd_snapshot();
DROP TRIGGER IF EXISTS finance_usd_snapshot ON public.shop_payment_attempts;
CREATE TRIGGER finance_usd_snapshot BEFORE INSERT OR UPDATE ON public.shop_payment_attempts FOR EACH ROW EXECUTE FUNCTION private.capture_finance_usd_snapshot();
DROP TRIGGER IF EXISTS finance_usd_snapshot ON public.host_meeting_payment_intents;
CREATE TRIGGER finance_usd_snapshot BEFORE INSERT OR UPDATE ON public.host_meeting_payment_intents FOR EACH ROW EXECUTE FUNCTION private.capture_finance_usd_snapshot();
DROP TRIGGER IF EXISTS finance_usd_snapshot ON public.payment_refunds;
CREATE TRIGGER finance_usd_snapshot BEFORE INSERT OR UPDATE ON public.payment_refunds FOR EACH ROW EXECUTE FUNCTION private.capture_finance_usd_snapshot();
DROP TRIGGER IF EXISTS finance_usd_snapshot ON public.admin_finance_expenses;
CREATE TRIGGER finance_usd_snapshot BEFORE INSERT OR UPDATE ON public.admin_finance_expenses FOR EACH ROW EXECUTE FUNCTION private.capture_finance_usd_snapshot();

-- Re-run the trigger for any already-confirmed payment rows so USD status is explicit.
UPDATE public.payments SET status = status WHERE status = 'succeeded';
UPDATE public.service_quote_payment_attempts SET status = status WHERE status = 'paid';
UPDATE public.movie_shop_payment_attempts SET status = status WHERE status = 'paid';
UPDATE public.shop_payment_attempts SET status = status WHERE status = 'paid';
UPDATE public.host_meeting_payment_intents SET status = status WHERE status IN ('paid','consumed');
UPDATE public.payment_refunds SET amount_kes = amount_kes;
UPDATE public.admin_finance_expenses SET amount_kes = amount_kes;

CREATE OR REPLACE FUNCTION public.admin_finance_report(
  p_from timestamptz DEFAULT NULL,
  p_to timestamptz DEFAULT NULL,
  p_limit integer DEFAULT 500
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_from timestamptz := coalesce(p_from, '2000-01-01 00:00:00+00'::timestamptz);
  v_to timestamptz := coalesce(p_to, now());
  v_limit integer := least(greatest(coalesce(p_limit, 500), 1), 1000);
  v_bucket text;
  v_summary jsonb;
  v_daily jsonb;
  v_transactions jsonb;
BEGIN
  IF NOT (private.is_admin() OR private.has_permission('finance.view') OR private.has_permission('analytics.view')) THEN
    RAISE EXCEPTION 'You need finance or analytics access to view the Venus wallet.' USING errcode = '42501';
  END IF;
  IF v_to <= v_from THEN
    RAISE EXCEPTION 'The end of the reporting range must be after the start.' USING errcode = '22023';
  END IF;
  v_bucket := CASE WHEN v_to - v_from > interval '400 days' THEN 'month' ELSE 'day' END;

  WITH tx AS (
    SELECT * FROM private.admin_finance_ledger
    WHERE occurred_at >= v_from AND occurred_at < v_to
  )
  SELECT jsonb_build_object(
    'gross_revenue_kes', coalesce(sum(amount_kes) FILTER (WHERE transaction_type = 'payment' AND is_confirmed), 0),
    'gross_revenue_usd', coalesce(sum(amount_usd) FILTER (WHERE transaction_type = 'payment' AND is_confirmed), 0),
    'services_kes', coalesce(sum(amount_kes) FILTER (WHERE source = 'service_quote' AND is_confirmed), 0),
    'services_usd', coalesce(sum(amount_usd) FILTER (WHERE source = 'service_quote' AND is_confirmed), 0),
    'movie_kes', coalesce(sum(amount_kes) FILTER (WHERE source = 'movie_shop' AND is_confirmed), 0),
    'movie_usd', coalesce(sum(amount_usd) FILTER (WHERE source = 'movie_shop' AND is_confirmed), 0),
    'shop_kes', coalesce(sum(amount_kes) FILTER (WHERE source = 'electronics_shop' AND is_confirmed), 0),
    'shop_usd', coalesce(sum(amount_usd) FILTER (WHERE source = 'electronics_shop' AND is_confirmed), 0),
    'meetings_kes', coalesce(sum(amount_kes) FILTER (WHERE source = 'meeting' AND is_confirmed), 0),
    'meetings_usd', coalesce(sum(amount_usd) FILTER (WHERE source = 'meeting' AND is_confirmed), 0),
    'contracts_kes', coalesce(sum(amount_kes) FILTER (WHERE source = 'contract_payment' AND is_confirmed), 0),
    'contracts_usd', coalesce(sum(amount_usd) FILTER (WHERE source = 'contract_payment' AND is_confirmed), 0),
    'refunds_kes', coalesce(-sum(amount_kes) FILTER (WHERE transaction_type = 'refund'), 0),
    'refunds_usd', coalesce(-sum(amount_usd) FILTER (WHERE transaction_type = 'refund'), 0),
    'expenses_kes', coalesce(-sum(amount_kes) FILTER (WHERE transaction_type = 'expense'), 0),
    'expenses_usd', coalesce(-sum(amount_usd) FILTER (WHERE transaction_type = 'expense'), 0),
    'net_kes', coalesce(sum(amount_kes) FILTER (WHERE (transaction_type = 'payment' AND is_confirmed) OR transaction_type IN ('refund', 'expense')), 0),
    'net_usd', coalesce(sum(amount_usd) FILTER (WHERE (transaction_type = 'payment' AND is_confirmed) OR transaction_type IN ('refund', 'expense')), 0),
    'unconverted_count', count(*) FILTER (WHERE amount_usd IS NULL AND ((transaction_type = 'payment' AND is_confirmed) OR transaction_type IN ('refund', 'expense'))),
    'paid_count', count(*) FILTER (WHERE transaction_type = 'payment' AND is_confirmed),
    'pending_count', count(*) FILTER (WHERE transaction_type = 'payment' AND status IN ('pending', 'initiated')),
    'failed_count', count(*) FILTER (WHERE transaction_type = 'payment' AND status IN ('failed', 'cancelled', 'timeout', 'abandoned')),
    'review_count', count(*) FILTER (WHERE transaction_type = 'payment' AND status = 'review_required'),
    'transaction_count', count(*)
  ) INTO v_summary
  FROM tx;

  WITH tx AS (
    SELECT * FROM private.admin_finance_ledger
    WHERE occurred_at >= v_from AND occurred_at < v_to
  ),
  buckets AS (
    SELECT generate_series(
      date_trunc(v_bucket, v_from AT TIME ZONE 'Africa/Nairobi'),
      date_trunc(v_bucket, (v_to - interval '1 microsecond') AT TIME ZONE 'Africa/Nairobi'),
      CASE WHEN v_bucket = 'month' THEN interval '1 month' ELSE interval '1 day' END
    )::date AS bucket
  ),
  tx_daily AS (
    SELECT date_trunc(v_bucket, occurred_at AT TIME ZONE 'Africa/Nairobi')::date AS bucket,
      coalesce(sum(amount_kes) FILTER (WHERE source = 'service_quote' AND is_confirmed), 0) AS services_kes, coalesce(sum(amount_usd) FILTER (WHERE source = 'service_quote' AND is_confirmed), 0) AS services_usd,
      coalesce(sum(amount_kes) FILTER (WHERE source = 'movie_shop' AND is_confirmed), 0) AS movie_kes, coalesce(sum(amount_usd) FILTER (WHERE source = 'movie_shop' AND is_confirmed), 0) AS movie_usd,
      coalesce(sum(amount_kes) FILTER (WHERE source = 'electronics_shop' AND is_confirmed), 0) AS shop_kes, coalesce(sum(amount_usd) FILTER (WHERE source = 'electronics_shop' AND is_confirmed), 0) AS shop_usd,
      coalesce(sum(amount_kes) FILTER (WHERE source = 'meeting' AND is_confirmed), 0) AS meetings_kes, coalesce(sum(amount_usd) FILTER (WHERE source = 'meeting' AND is_confirmed), 0) AS meetings_usd,
      coalesce(sum(amount_kes) FILTER (WHERE source = 'contract_payment' AND is_confirmed), 0) AS contracts_kes, coalesce(sum(amount_usd) FILTER (WHERE source = 'contract_payment' AND is_confirmed), 0) AS contracts_usd,
      coalesce(-sum(amount_kes) FILTER (WHERE transaction_type = 'refund'), 0) AS refunds_kes, coalesce(-sum(amount_usd) FILTER (WHERE transaction_type = 'refund'), 0) AS refunds_usd,
      coalesce(-sum(amount_kes) FILTER (WHERE transaction_type = 'expense'), 0) AS expenses_kes, coalesce(-sum(amount_usd) FILTER (WHERE transaction_type = 'expense'), 0) AS expenses_usd,
      coalesce(sum(amount_kes) FILTER (WHERE transaction_type = 'payment' AND is_confirmed), 0) AS gross_kes, coalesce(sum(amount_usd) FILTER (WHERE transaction_type = 'payment' AND is_confirmed), 0) AS gross_usd,
      coalesce(sum(amount_kes) FILTER (WHERE (transaction_type = 'payment' AND is_confirmed) OR transaction_type IN ('refund', 'expense')), 0) AS net_kes, coalesce(sum(amount_usd) FILTER (WHERE (transaction_type = 'payment' AND is_confirmed) OR transaction_type IN ('refund', 'expense')), 0) AS net_usd
    FROM tx GROUP BY 1
  ),
  request_daily AS (
    SELECT date_trunc(v_bucket, q.created_at AT TIME ZONE 'Africa/Nairobi')::date AS bucket, count(*) AS total
    FROM public.quote_requests q WHERE q.created_at >= v_from AND q.created_at < v_to GROUP BY 1
  ),
  order_daily AS (
    SELECT date_trunc(v_bucket, o.created_at AT TIME ZONE 'Africa/Nairobi')::date AS bucket, count(*) AS total
    FROM public.customer_orders o WHERE o.created_at >= v_from AND o.created_at < v_to GROUP BY 1
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'day', b.bucket,
    'services_kes', coalesce(d.services_kes, 0), 'services_usd', coalesce(d.services_usd, 0),
    'movie_kes', coalesce(d.movie_kes, 0), 'movie_usd', coalesce(d.movie_usd, 0),
    'shop_kes', coalesce(d.shop_kes, 0), 'shop_usd', coalesce(d.shop_usd, 0),
    'meetings_kes', coalesce(d.meetings_kes, 0), 'meetings_usd', coalesce(d.meetings_usd, 0),
    'contracts_kes', coalesce(d.contracts_kes, 0), 'contracts_usd', coalesce(d.contracts_usd, 0),
    'refunds_kes', coalesce(d.refunds_kes, 0), 'refunds_usd', coalesce(d.refunds_usd, 0),
    'expenses_kes', coalesce(d.expenses_kes, 0), 'expenses_usd', coalesce(d.expenses_usd, 0),
    'gross_kes', coalesce(d.gross_kes, 0), 'gross_usd', coalesce(d.gross_usd, 0),
    'net_kes', coalesce(d.net_kes, 0), 'net_usd', coalesce(d.net_usd, 0),
    'requests', coalesce(r.total, 0),
    'orders', coalesce(o.total, 0)
  ) ORDER BY b.bucket), '[]'::jsonb)
  INTO v_daily
  FROM buckets b
  LEFT JOIN tx_daily d ON d.bucket = b.bucket
  LEFT JOIN request_daily r ON r.bucket = b.bucket
  LEFT JOIN order_daily o ON o.bucket = b.bucket;

  WITH tx AS (
    SELECT * FROM private.admin_finance_ledger
    WHERE occurred_at >= v_from AND occurred_at < v_to
  ), limited AS (
    SELECT * FROM tx ORDER BY occurred_at DESC, source, source_id LIMIT v_limit
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', source || ':' || source_id,
    'source', source,
    'transaction_type', transaction_type,
    'description', description,
    'provider', provider,
    'reference', reference,
    'status', status,
    'amount_kes', amount_kes,
    'amount_usd', amount_usd, 'fx_rate', fx_rate, 'fx_date', fx_date, 'fx_status', fx_status,
    'occurred_at', occurred_at,
    'is_confirmed', is_confirmed
  ) ORDER BY occurred_at DESC), '[]'::jsonb)
  INTO v_transactions
  FROM limited;

  RETURN jsonb_build_object(
    'range', jsonb_build_object('from', v_from, 'to', v_to, 'bucket', v_bucket),
    'summary', coalesce(v_summary, '{}'::jsonb),
    'daily', coalesce(v_daily, '[]'::jsonb),
    'transactions', coalesce(v_transactions, '[]'::jsonb),
    'generated_at', now()
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_finance_report(timestamptz, timestamptz, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_finance_report(timestamptz, timestamptz, integer) TO authenticated;

-- Keep the existing analytics response shape, but source its financial totals and series
-- from the unified ledger so meetings, both shops, contracts, refunds and expenses appear.


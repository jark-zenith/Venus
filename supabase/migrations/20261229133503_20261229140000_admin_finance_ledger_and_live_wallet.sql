-- Venus admin finance ledger: unified reporting over existing verified payment sources.
-- Existing payment callbacks remain the source of truth; no payment rows are duplicated.

CREATE TABLE IF NOT EXISTS public.admin_finance_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  amount_kes integer NOT NULL CHECK (amount_kes > 0),
  category text NOT NULL CHECK (char_length(btrim(category)) BETWEEN 2 AND 60),
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 3 AND 240),
  expense_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Africa/Nairobi')::date,
  reference text,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_finance_expenses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_finance_expenses FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.admin_finance_expenses TO authenticated;

DROP POLICY IF EXISTS "Finance staff read recorded expenses" ON public.admin_finance_expenses;
CREATE POLICY "Finance staff read recorded expenses"
  ON public.admin_finance_expenses FOR SELECT TO authenticated
  USING (private.has_permission('finance.view'));
DROP POLICY IF EXISTS "Founders record business expenses" ON public.admin_finance_expenses;
CREATE POLICY "Founders record business expenses"
  ON public.admin_finance_expenses FOR INSERT TO authenticated
  WITH CHECK (private.is_admin() AND created_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS "Founders update business expenses" ON public.admin_finance_expenses;
CREATE POLICY "Founders update business expenses"
  ON public.admin_finance_expenses FOR UPDATE TO authenticated
  USING (private.is_admin()) WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS "Founders delete business expenses" ON public.admin_finance_expenses;
CREATE POLICY "Founders delete business expenses"
  ON public.admin_finance_expenses FOR DELETE TO authenticated
  USING (private.is_admin());

-- The restrictive meeting-payment policy remains in place for customers, but explicitly
-- permits finance-authorized administrators to see the verified payment records.
ALTER POLICY "Registered Venus accounts only read meeting payments"
  ON public.host_meeting_payment_intents
  USING (private.is_registered_meeting_user() OR private.has_permission('finance.view'));
DROP POLICY IF EXISTS "Finance staff read host meeting payment intents" ON public.host_meeting_payment_intents;
CREATE POLICY "Finance staff read host meeting payment intents"
  ON public.host_meeting_payment_intents FOR SELECT TO authenticated
  USING (private.has_permission('finance.view'));

CREATE INDEX IF NOT EXISTS admin_finance_expenses_date_idx
  ON public.admin_finance_expenses (expense_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS payments_status_updated_idx
  ON public.payments (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS service_quote_attempts_status_paid_idx
  ON public.service_quote_payment_attempts (status, paid_at DESC);
CREATE INDEX IF NOT EXISTS movie_shop_attempts_status_paid_idx
  ON public.movie_shop_payment_attempts (status, paid_at DESC);
CREATE INDEX IF NOT EXISTS shop_attempts_status_paid_idx
  ON public.shop_payment_attempts (status, paid_at DESC);
CREATE INDEX IF NOT EXISTS meeting_payment_status_verified_idx
  ON public.host_meeting_payment_intents (status, verified_at DESC);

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
  (p.status = 'succeeded') AS is_confirmed
FROM public.payments p
UNION ALL
SELECT
  'service_quote'::text, a.id::text, 'payment'::text, 'Service quote payment'::text,
  a.provider::text, coalesce(a.receipt_number, a.reference, a.checkout_request_id, a.merchant_request_id, a.id::text),
  a.status::text, a.amount_kes::bigint,
  coalesce(a.paid_at, a.created_at),
  (a.status = 'paid' AND a.paid_at IS NOT NULL)
FROM public.service_quote_payment_attempts a
UNION ALL
SELECT
  'movie_shop'::text, a.id::text, 'payment'::text, ('Movie Shop — ' || o.product_title)::text,
  a.provider::text, coalesce(a.receipt_number, a.reference, a.checkout_request_id, a.merchant_request_id, a.id::text),
  a.status::text, a.amount_kes::bigint,
  coalesce(a.paid_at, o.paid_at, a.created_at),
  (a.status = 'paid' AND a.paid_at IS NOT NULL AND o.status = 'paid')
FROM public.movie_shop_payment_attempts a
JOIN public.movie_shop_orders o ON o.id = a.order_id
WHERE NOT o.test_mode
UNION ALL
SELECT
  'electronics_shop'::text, a.id::text, 'payment'::text, ('Venus Shop — ' || o.product_title)::text,
  a.provider::text, coalesce(a.receipt_number, a.reference, a.checkout_request_id, a.merchant_request_id, a.id::text),
  a.status::text, a.amount_kes::bigint,
  coalesce(a.paid_at, o.paid_at, a.created_at),
  (a.status = 'paid' AND a.paid_at IS NOT NULL AND o.status = 'paid')
FROM public.shop_payment_attempts a
JOIN public.shop_orders o ON o.id = a.order_id
WHERE NOT o.test_mode
UNION ALL
SELECT
  'meeting'::text, i.id::text, 'payment'::text, ('Host meeting — ' || i.plan)::text,
  i.provider::text, coalesce(i.mpesa_receipt, i.gateway_transaction_id, i.reference),
  i.status::text, i.amount_kes::bigint,
  coalesce(i.verified_at, i.created_at),
  (i.status IN ('paid', 'consumed') AND i.verified_at IS NOT NULL)
FROM public.host_meeting_payment_intents i
WHERE i.amount_kes IS NOT NULL
UNION ALL
SELECT
  'refund'::text, r.id::text, 'refund'::text, ('Refund — ' || r.source)::text,
  'refund'::text, coalesce(r.provider_reference, r.payment_reference),
  'refunded'::text, -r.amount_kes::bigint, r.refunded_at, true
FROM public.payment_refunds r
UNION ALL
SELECT
  'expense'::text, e.id::text, 'expense'::text, (e.category || ' — ' || e.description)::text,
  'manual'::text, e.reference, 'recorded'::text, -e.amount_kes::bigint,
  (e.expense_date::timestamp AT TIME ZONE 'Africa/Nairobi'), true
FROM public.admin_finance_expenses e;

REVOKE ALL ON TABLE private.admin_finance_ledger FROM anon, authenticated, public;


-- Realtime subscriptions notify the founder wallet when any tracked source changes.
DO $publication$
DECLARE
  v_table text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY ARRAY[
      'payments',
      'service_quote_payment_attempts',
      'movie_shop_payment_attempts',
      'movie_shop_orders',
      'shop_payment_attempts',
      'shop_orders',
      'host_meeting_payment_intents',
      'payment_refunds',
      'admin_finance_expenses'
    ] LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END;
$publication$;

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
    'services_kes', coalesce(sum(amount_kes) FILTER (WHERE source = 'service_quote' AND is_confirmed), 0),
    'movie_kes', coalesce(sum(amount_kes) FILTER (WHERE source = 'movie_shop' AND is_confirmed), 0),
    'shop_kes', coalesce(sum(amount_kes) FILTER (WHERE source = 'electronics_shop' AND is_confirmed), 0),
    'meetings_kes', coalesce(sum(amount_kes) FILTER (WHERE source = 'meeting' AND is_confirmed), 0),
    'contracts_kes', coalesce(sum(amount_kes) FILTER (WHERE source = 'contract_payment' AND is_confirmed), 0),
    'refunds_kes', coalesce(-sum(amount_kes) FILTER (WHERE transaction_type = 'refund'), 0),
    'expenses_kes', coalesce(-sum(amount_kes) FILTER (WHERE transaction_type = 'expense'), 0),
    'net_kes', coalesce(sum(amount_kes) FILTER (WHERE (transaction_type = 'payment' AND is_confirmed) OR transaction_type IN ('refund', 'expense')), 0),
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
      coalesce(sum(amount_kes) FILTER (WHERE source = 'service_quote' AND is_confirmed), 0) AS services_kes,
      coalesce(sum(amount_kes) FILTER (WHERE source = 'movie_shop' AND is_confirmed), 0) AS movie_kes,
      coalesce(sum(amount_kes) FILTER (WHERE source = 'electronics_shop' AND is_confirmed), 0) AS shop_kes,
      coalesce(sum(amount_kes) FILTER (WHERE source = 'meeting' AND is_confirmed), 0) AS meetings_kes,
      coalesce(sum(amount_kes) FILTER (WHERE source = 'contract_payment' AND is_confirmed), 0) AS contracts_kes,
      coalesce(-sum(amount_kes) FILTER (WHERE transaction_type = 'refund'), 0) AS refunds_kes,
      coalesce(-sum(amount_kes) FILTER (WHERE transaction_type = 'expense'), 0) AS expenses_kes,
      coalesce(sum(amount_kes) FILTER (WHERE transaction_type = 'payment' AND is_confirmed), 0) AS gross_kes,
      coalesce(sum(amount_kes) FILTER (WHERE (transaction_type = 'payment' AND is_confirmed) OR transaction_type IN ('refund', 'expense')), 0) AS net_kes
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
    'services_kes', coalesce(d.services_kes, 0),
    'movie_kes', coalesce(d.movie_kes, 0),
    'shop_kes', coalesce(d.shop_kes, 0),
    'meetings_kes', coalesce(d.meetings_kes, 0),
    'contracts_kes', coalesce(d.contracts_kes, 0),
    'refunds_kes', coalesce(d.refunds_kes, 0),
    'expenses_kes', coalesce(d.expenses_kes, 0),
    'gross_kes', coalesce(d.gross_kes, 0),
    'net_kes', coalesce(d.net_kes, 0),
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

CREATE OR REPLACE FUNCTION public.admin_business_metrics(p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_from timestamptz := coalesce(p_from, now() - interval '30 days');
  v_to timestamptz := coalesce(p_to, now());
  v_prev_from timestamptz;
  v_revenue jsonb;
  v_previous jsonb;
  v_daily jsonb;
  v_requests jsonb;
  v_orders jsonb;
  v_quotations jsonb;
  v_payments jsonb;
  v_outstanding jsonb;
  v_users jsonb;
  v_projects jsonb;
  v_movie jsonb;
  v_finance jsonb;
  v_previous_finance jsonb;
begin
  if not private.has_permission('analytics.view') then
    raise exception 'You need analytics access to view business metrics.' using errcode = '42501';
  end if;
  if v_to <= v_from then
    raise exception 'The end of the range must be after the start.' using errcode = '22023';
  end if;
  if v_to - v_from > interval '400 days' then
    raise exception 'Choose a range of up to 400 days.' using errcode = '22023';
  end if;
  v_prev_from := v_from - (v_to - v_from);

  select jsonb_build_object(
    'services_kes', coalesce((select sum(a.amount_kes) from public.service_quote_payment_attempts a
      where a.status = 'paid' and a.paid_at >= v_from and a.paid_at < v_to), 0),
    'movie_kes', coalesce((select sum(o.amount_kes) from public.movie_shop_orders o
      where o.status = 'paid' and not o.test_mode and o.paid_at >= v_from and o.paid_at < v_to), 0),
    'refunds_kes', coalesce((select sum(r.amount_kes) from public.payment_refunds r
      where r.refunded_at >= v_from and r.refunded_at < v_to), 0),
    'paid_count', (select count(*) from public.service_quote_payment_attempts a
      where a.status = 'paid' and a.paid_at >= v_from and a.paid_at < v_to)
      + (select count(*) from public.movie_shop_orders o
      where o.status = 'paid' and not o.test_mode and o.paid_at >= v_from and o.paid_at < v_to)
  ) into v_revenue;

  select jsonb_build_object(
    'services_kes', coalesce((select sum(a.amount_kes) from public.service_quote_payment_attempts a
      where a.status = 'paid' and a.paid_at >= v_prev_from and a.paid_at < v_from), 0),
    'movie_kes', coalesce((select sum(o.amount_kes) from public.movie_shop_orders o
      where o.status = 'paid' and not o.test_mode and o.paid_at >= v_prev_from and o.paid_at < v_from), 0),
    'refunds_kes', coalesce((select sum(r.amount_kes) from public.payment_refunds r
      where r.refunded_at >= v_prev_from and r.refunded_at < v_from), 0),
    'requests', (select count(*) from public.quote_requests q
      where q.created_at >= v_prev_from and q.created_at < v_from),
    'orders', (select count(*) from public.customer_orders o
      where o.created_at >= v_prev_from and o.created_at < v_from),
    'new_users', (select count(*) from public.profiles p
      where p.created_at >= v_prev_from and p.created_at < v_from)
  ) into v_previous;

  with days as (
    select d::date as day
    from generate_series(
      (v_from at time zone 'Africa/Nairobi')::date,
      ((v_to - interval '1 microsecond') at time zone 'Africa/Nairobi')::date,
      interval '1 day'
    ) d
  ),
  service_paid as (
    select (a.paid_at at time zone 'Africa/Nairobi')::date as day, sum(a.amount_kes) as kes
    from public.service_quote_payment_attempts a
    where a.status = 'paid' and a.paid_at >= v_from and a.paid_at < v_to
    group by 1
  ),
  movie_paid as (
    select (o.paid_at at time zone 'Africa/Nairobi')::date as day, sum(o.amount_kes) as kes
    from public.movie_shop_orders o
    where o.status = 'paid' and not o.test_mode and o.paid_at >= v_from and o.paid_at < v_to
    group by 1
  ),
  refunded as (
    select (r.refunded_at at time zone 'Africa/Nairobi')::date as day, sum(r.amount_kes) as kes
    from public.payment_refunds r
    where r.refunded_at >= v_from and r.refunded_at < v_to
    group by 1
  ),
  requested as (
    select (q.created_at at time zone 'Africa/Nairobi')::date as day, count(*) as total
    from public.quote_requests q
    where q.created_at >= v_from and q.created_at < v_to
    group by 1
  ),
  ordered as (
    select (o.created_at at time zone 'Africa/Nairobi')::date as day, count(*) as total
    from public.customer_orders o
    where o.created_at >= v_from and o.created_at < v_to
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', d.day,
    'services_kes', coalesce(sp.kes, 0),
    'movie_kes', coalesce(mp.kes, 0),
    'refunds_kes', coalesce(rf.kes, 0),
    'requests', coalesce(rq.total, 0),
    'orders', coalesce(od.total, 0)
  ) order by d.day), '[]'::jsonb)
  into v_daily
  from days d
  left join service_paid sp on sp.day = d.day
  left join movie_paid mp on mp.day = d.day
  left join refunded rf on rf.day = d.day
  left join requested rq on rq.day = d.day
  left join ordered od on od.day = d.day;

  select jsonb_build_object(
    'total', count(*),
    'from_orders', count(*) filter (where q.order_id is not null),
    'by_status', jsonb_build_object(
      'new', count(*) filter (where q.status = 'new'),
      'contacted', count(*) filter (where q.status = 'contacted'),
      'quoted', count(*) filter (where q.status = 'quoted'),
      'won', count(*) filter (where q.status = 'won'),
      'lost', count(*) filter (where q.status = 'lost')
    ),
    'by_service', coalesce((
      select jsonb_agg(jsonb_build_object('service', s.service, 'title', private.service_label(s.service),
        'count', s.total, 'won', s.won) order by s.total desc, s.service)
      from (
        select q2.service, count(*) as total, count(*) filter (where q2.status = 'won') as won
        from public.quote_requests q2
        where q2.created_at >= v_from and q2.created_at < v_to
        group by q2.service
      ) s
    ), '[]'::jsonb)
  ) into v_requests
  from public.quote_requests q
  where q.created_at >= v_from and q.created_at < v_to;

  select jsonb_build_object(
    'total', count(*),
    'cancelled', count(*) filter (where o.status = 'cancelled'),
    'indicative_kes', coalesce(sum(o.indicative_total_kes) filter (where o.status <> 'cancelled'), 0)
  ) into v_orders
  from public.customer_orders o
  where o.created_at >= v_from and o.created_at < v_to;

  select jsonb_build_object(
    'created', count(*),
    'total_kes', coalesce(sum(sq.total_kes), 0),
    'average_kes', coalesce(round(avg(sq.total_kes)), 0),
    'cancelled', count(*) filter (where sq.status = 'cancelled')
  ) into v_quotations
  from public.service_quotes sq
  where sq.created_at >= v_from and sq.created_at < v_to;

  select jsonb_build_object(
    'pending', count(*) filter (where a.status = 'pending'),
    'paid', count(*) filter (where a.status = 'paid'),
    'failed', count(*) filter (where a.status = 'failed'),
    'abandoned', count(*) filter (where a.status = 'abandoned'),
    'review_required', count(*) filter (where a.status = 'review_required')
  ) into v_payments
  from public.service_quote_payment_attempts a
  where a.created_at >= v_from and a.created_at < v_to;

  select jsonb_build_object(
    'due_kes', coalesce(sum(i.amount_kes) filter (where i.status in ('due', 'link_issued', 'pending', 'failed')), 0),
    'due_count', count(*) filter (where i.status in ('due', 'link_issued', 'pending', 'failed')),
    'review_required', count(*) filter (where i.status = 'review_required'),
    'locked_kes', coalesce(sum(i.amount_kes) filter (where i.status = 'locked'), 0)
  ) into v_outstanding
  from public.service_quote_installments i
  join public.service_quotes sq on sq.id = i.service_quote_id
  where sq.status <> 'cancelled';

  select jsonb_build_object(
    'total', (select count(*) from public.profiles),
    'new_total', count(*),
    'new_clients', count(*) filter (where p.account_type = 'client'),
    'new_freelancers', count(*) filter (where p.account_type = 'freelancer'),
    'new_unassigned', count(*) filter (where p.account_type is null)
  ) into v_users
  from public.profiles p
  where p.created_at >= v_from and p.created_at < v_to;

  select jsonb_build_object(
    'planning', count(*) filter (where pr.status = 'planning'),
    'active', count(*) filter (where pr.status = 'active'),
    'on_hold', count(*) filter (where pr.status = 'on_hold'),
    'completed', count(*) filter (where pr.status = 'completed'),
    'cancelled', count(*) filter (where pr.status = 'cancelled'),
    'overdue_tasks', (select count(*) from public.project_tasks t
      join public.projects p2 on p2.id = t.project_id
      where t.status <> 'done' and t.due_date < (now() at time zone 'Africa/Nairobi')::date
        and p2.status in ('planning', 'active', 'on_hold'))
  ) into v_projects
  from public.projects pr;

  select jsonb_build_object(
    'paid_orders', count(*) filter (where o.status = 'paid' and o.paid_at >= v_from and o.paid_at < v_to),
    'awaiting_delivery', count(*) filter (where o.status = 'paid' and o.fulfillment_status = 'awaiting_delivery'),
    'overdue_deliveries', count(*) filter (where o.status = 'paid'
      and o.fulfillment_status in ('blocked_pending_rights', 'awaiting_delivery') and o.delivery_due_at < now())
  ) into v_movie
  from public.movie_shop_orders o
  where not o.test_mode;

  v_finance := public.admin_finance_report(v_from, v_to, 1);
  v_previous_finance := public.admin_finance_report(v_prev_from, v_from, 1);
  v_revenue := coalesce(v_finance->'summary', '{}'::jsonb);
  v_daily := coalesce(v_finance->'daily', '[]'::jsonb);
  v_previous := v_previous || coalesce(v_previous_finance->'summary', '{}'::jsonb);

  return jsonb_build_object(
    'range', jsonb_build_object('from', v_from, 'to', v_to, 'previous_from', v_prev_from),
    'revenue', v_revenue,
    'previous', v_previous,
    'daily', v_daily,
    'requests', v_requests,
    'orders', v_orders,
    'quotations', v_quotations,
    'payments', v_payments,
    'outstanding', v_outstanding,
    'users', v_users,
    'projects', v_projects,
    'movie', v_movie,
    'generated_at', now()
  );
end;
$function$


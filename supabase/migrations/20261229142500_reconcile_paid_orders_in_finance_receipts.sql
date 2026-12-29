CREATE OR REPLACE VIEW private.admin_finance_ledger AS
SELECT
  'contract_payment'::text AS source, p.id::text AS source_id, 'payment'::text AS transaction_type,
  'Contract payment'::text AS description, p.provider::text AS provider,
  coalesce(p.mpesa_receipt, p.checkout_request_id, p.merchant_request_id, p.id::text) AS reference,
  p.status::text AS status, p.amount_kes::bigint AS amount_kes,
  CASE WHEN p.status = 'succeeded' THEN p.updated_at ELSE p.created_at END AS occurred_at,
  (p.status = 'succeeded') AS is_confirmed
FROM public.payments p
UNION ALL
SELECT
  'service_quote'::text, a.id::text, 'payment'::text, 'Service quote payment'::text,
  a.provider::text, coalesce(a.receipt_number, a.reference, a.checkout_request_id, a.merchant_request_id, a.id::text),
  a.status::text, a.amount_kes::bigint, coalesce(a.paid_at, a.created_at),
  (a.status = 'paid' AND a.paid_at IS NOT NULL)
FROM public.service_quote_payment_attempts a
UNION ALL
SELECT
  'movie_shop'::text, o.id::text, 'payment'::text, ('Movie Shop - ' || o.product_title)::text,
  coalesce(a.provider, 'unknown')::text,
  coalesce(a.receipt_number, a.reference, a.checkout_request_id, a.merchant_request_id, o.payment_reference, o.id::text),
  CASE WHEN o.status = 'paid' THEN 'paid' ELSE coalesce(a.status, o.status) END,
  coalesce(a.amount_kes, o.amount_kes)::bigint,
  coalesce(a.paid_at, o.paid_at, a.created_at, o.created_at),
  (o.status = 'paid' AND o.paid_at IS NOT NULL)
FROM public.movie_shop_orders o
LEFT JOIN LATERAL (
  SELECT p.provider, p.reference, p.checkout_request_id, p.merchant_request_id, p.receipt_number,
    p.status, p.amount_kes, p.paid_at, p.created_at
  FROM public.movie_shop_payment_attempts p
  WHERE p.order_id = o.id
  ORDER BY CASE WHEN p.status = 'paid' THEN 0 ELSE 1 END,
    p.paid_at DESC NULLS LAST, p.created_at DESC
  LIMIT 1
) a ON true
WHERE NOT o.test_mode
UNION ALL
SELECT
  'electronics_shop'::text, o.id::text, 'payment'::text, ('Venus Shop - ' || o.product_title)::text,
  coalesce(a.provider, 'unknown')::text,
  coalesce(a.receipt_number, a.reference, a.checkout_request_id, a.merchant_request_id, o.payment_reference, o.id::text),
  CASE WHEN o.status = 'paid' THEN 'paid' ELSE coalesce(a.status, o.status) END,
  coalesce(a.amount_kes, o.amount_kes)::bigint,
  coalesce(a.paid_at, o.paid_at, a.created_at, o.created_at),
  (o.status = 'paid' AND o.paid_at IS NOT NULL)
FROM public.shop_orders o
LEFT JOIN LATERAL (
  SELECT p.provider, p.reference, p.checkout_request_id, p.merchant_request_id, p.receipt_number,
    p.status, p.amount_kes, p.paid_at, p.created_at
  FROM public.shop_payment_attempts p
  WHERE p.order_id = o.id
  ORDER BY CASE WHEN p.status = 'paid' THEN 0 ELSE 1 END,
    p.paid_at DESC NULLS LAST, p.created_at DESC
  LIMIT 1
) a ON true
WHERE NOT o.test_mode
UNION ALL
SELECT
  'meeting'::text, i.id::text, 'payment'::text, ('Host meeting - ' || i.plan)::text,
  i.provider::text, coalesce(i.mpesa_receipt, i.gateway_transaction_id, i.reference),
  i.status::text, i.amount_kes::bigint, coalesce(i.verified_at, i.created_at),
  (i.status IN ('paid', 'consumed') AND i.verified_at IS NOT NULL)
FROM public.host_meeting_payment_intents i
WHERE i.amount_kes IS NOT NULL
UNION ALL
SELECT
  'refund'::text, r.id::text, 'refund'::text, ('Refund - ' || r.source)::text,
  'refund'::text, coalesce(r.provider_reference, r.payment_reference),
  'refunded'::text, -r.amount_kes::bigint, r.refunded_at, true
FROM public.payment_refunds r
UNION ALL
SELECT
  'expense'::text, e.id::text, 'expense'::text, (e.category || ' - ' || e.description)::text,
  'manual'::text, e.reference, 'recorded'::text, -e.amount_kes::bigint,
  (e.expense_date::timestamp AT TIME ZONE 'Africa/Nairobi'), true
FROM public.admin_finance_expenses e;

REVOKE ALL ON TABLE private.admin_finance_ledger FROM anon, authenticated, public;


CREATE OR REPLACE FUNCTION public.admin_finance_receipts(p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_limit integer DEFAULT 500)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_from timestamptz := coalesce(p_from, '2000-01-01 00:00:00+00'::timestamptz);
  v_to timestamptz := coalesce(p_to, now());
  v_limit integer := least(greatest(coalesce(p_limit, 500), 1), 1000);
  v_rows jsonb;
BEGIN
  IF NOT (private.is_admin() OR private.has_permission('finance.view')) THEN
    RAISE EXCEPTION 'You need finance access to view payment receipts.' USING errcode = '42501';
  END IF;
  IF v_to <= v_from THEN
    RAISE EXCEPTION 'The end of the reporting range must be after the start.' USING errcode = '22023';
  END IF;

  WITH raw_rows AS (
    SELECT
      'contract_payment'::text AS source, p.id::text AS source_id, 'payment'::text AS transaction_type,
      'Contract payment'::text AS description, p.provider::text AS provider,
      coalesce(p.checkout_request_id, p.merchant_request_id, p.id::text) AS reference,
      p.mpesa_receipt::text AS provider_receipt, p.status::text AS status,
      p.amount_kes::bigint AS amount_kes,
      CASE WHEN p.status = 'succeeded' THEN p.updated_at ELSE p.created_at END AS occurred_at,
      (p.status = 'succeeded') AS is_confirmed,
      coalesce(nullif(concat_ws(' ', pr.first_name, pr.last_name), ''), u.email)::text AS customer_name,
      u.email::text AS customer_email, p.phone_last4::text AS phone_last4,
      c.id::text AS order_reference, 0::bigint AS refunded_kes
    FROM public.payments p
    JOIN public.contracts c ON c.id = p.contract_id
    LEFT JOIN public.profiles pr ON pr.id = p.payer_id
    LEFT JOIN auth.users u ON u.id = p.payer_id

    UNION ALL

    SELECT
      'service_quote', a.id::text, 'payment',
      private.service_label(qr.service) || ' - ' || initcap(i.stage),
      a.provider::text, a.reference::text, a.receipt_number::text, a.status::text,
      a.amount_kes::bigint, coalesce(a.paid_at, a.created_at),
      (a.status = 'paid' AND a.paid_at IS NOT NULL),
      qr.name::text, qr.email::text,
      CASE WHEN qr.phone IS NULL THEN NULL ELSE right(regexp_replace(qr.phone, '[^0-9]', '', 'g'), 4) END,
      co.order_number::text,
      coalesce((SELECT sum(r.amount_kes) FROM public.payment_refunds r WHERE r.payment_reference = a.reference), 0)::bigint
    FROM public.service_quote_payment_attempts a
    JOIN public.service_quote_installments i ON i.id = a.installment_id
    JOIN public.service_quotes sq ON sq.id = i.service_quote_id
    JOIN public.quote_requests qr ON qr.id = sq.quote_request_id
    LEFT JOIN public.customer_orders co ON co.id = qr.order_id

    UNION ALL

    SELECT
      'movie_shop', o.id::text, 'payment',
      ('Movie Shop - ' || o.product_title)::text, coalesce(a.provider, 'unknown')::text,
      coalesce(a.reference, a.checkout_request_id, a.merchant_request_id, o.payment_reference, o.id::text),
      a.receipt_number::text,
      CASE WHEN o.status = 'paid' THEN 'paid' ELSE coalesce(a.status, o.status) END,
      coalesce(a.amount_kes, o.amount_kes)::bigint,
      coalesce(a.paid_at, o.paid_at, a.created_at, o.created_at),
      (o.status = 'paid' AND o.paid_at IS NOT NULL),
      o.customer_email::text, o.customer_email::text,
      CASE WHEN o.customer_whatsapp IS NULL THEN NULL ELSE right(regexp_replace(o.customer_whatsapp, '[^0-9]', '', 'g'), 4) END,
      o.id::text,
      coalesce((SELECT sum(r.amount_kes) FROM public.payment_refunds r WHERE r.movie_order_id = o.id), 0)::bigint
    FROM public.movie_shop_orders o
    LEFT JOIN LATERAL (
      SELECT p.provider, p.reference, p.checkout_request_id, p.merchant_request_id, p.receipt_number,
        p.status, p.amount_kes, p.paid_at, p.created_at
      FROM public.movie_shop_payment_attempts p
      WHERE p.order_id = o.id
      ORDER BY CASE WHEN p.status = 'paid' THEN 0 ELSE 1 END,
        p.paid_at DESC NULLS LAST, p.created_at DESC
      LIMIT 1
    ) a ON true
    WHERE NOT o.test_mode

    UNION ALL

    SELECT
      'electronics_shop', o.id::text, 'payment',
      ('Venus Shop - ' || o.product_title)::text, coalesce(a.provider, 'unknown')::text,
      coalesce(a.reference, a.checkout_request_id, a.merchant_request_id, o.payment_reference, o.id::text),
      a.receipt_number::text,
      CASE WHEN o.status = 'paid' THEN 'paid' ELSE coalesce(a.status, o.status) END,
      coalesce(a.amount_kes, o.amount_kes)::bigint,
      coalesce(a.paid_at, o.paid_at, a.created_at, o.created_at),
      (o.status = 'paid' AND o.paid_at IS NOT NULL),
      o.customer_name::text, o.customer_email::text,
      CASE WHEN o.customer_phone IS NULL THEN NULL ELSE right(regexp_replace(o.customer_phone, '[^0-9]', '', 'g'), 4) END,
      o.id::text, 0::bigint
    FROM public.shop_orders o
    LEFT JOIN LATERAL (
      SELECT p.provider, p.reference, p.checkout_request_id, p.merchant_request_id, p.receipt_number,
        p.status, p.amount_kes, p.paid_at, p.created_at
      FROM public.shop_payment_attempts p
      WHERE p.order_id = o.id
      ORDER BY CASE WHEN p.status = 'paid' THEN 0 ELSE 1 END,
        p.paid_at DESC NULLS LAST, p.created_at DESC
      LIMIT 1
    ) a ON true
    WHERE NOT o.test_mode

    UNION ALL

    SELECT
      'meeting', i.id::text, 'payment',
      ('Host meeting - ' || initcap(i.plan))::text, i.provider::text,
      i.reference::text, i.mpesa_receipt::text,
      CASE WHEN i.status IN ('paid', 'consumed') AND i.verified_at IS NOT NULL THEN 'paid' ELSE i.status END,
      i.amount_kes::bigint, coalesce(i.verified_at, i.created_at),
      (i.status IN ('paid', 'consumed') AND i.verified_at IS NOT NULL),
      coalesce(nullif(concat_ws(' ', pr.first_name, pr.last_name), ''), u.email)::text,
      coalesce(i.customer_email, u.email)::text, i.phone_last4::text,
      i.meeting_id::text, 0::bigint
    FROM public.host_meeting_payment_intents i
    LEFT JOIN public.profiles pr ON pr.id = i.user_id
    LEFT JOIN auth.users u ON u.id = i.user_id
    WHERE i.amount_kes IS NOT NULL

    UNION ALL

    SELECT
      'refund', r.id::text, 'refund',
      ('Refund - ' || r.source)::text, 'refund'::text,
      r.payment_reference::text, r.provider_reference::text, 'refunded'::text,
      -r.amount_kes::bigint, r.refunded_at, true,
      coalesce(qr.name, mo.customer_email)::text, coalesce(qr.email, mo.customer_email)::text,
      NULL::text, coalesce(mo.id::text, sq.id::text), 0::bigint
    FROM public.payment_refunds r
    LEFT JOIN public.service_quote_installments i ON i.id = r.installment_id
    LEFT JOIN public.service_quotes sq ON sq.id = i.service_quote_id
    LEFT JOIN public.quote_requests qr ON qr.id = sq.quote_request_id
    LEFT JOIN public.movie_shop_orders mo ON mo.id = r.movie_order_id

    UNION ALL

    SELECT
      'expense', e.id::text, 'expense',
      (e.category || ' - ' || e.description)::text, 'manual'::text,
      e.reference::text, e.reference::text, 'recorded'::text,
      -e.amount_kes::bigint, (e.expense_date::timestamp AT TIME ZONE 'Africa/Nairobi'),
      true, 'Business expense'::text, u.email::text, NULL::text, e.id::text, 0::bigint
    FROM public.admin_finance_expenses e
    LEFT JOIN auth.users u ON u.id = e.created_by
  ),
  limited AS (
    SELECT * FROM raw_rows
    WHERE occurred_at >= v_from AND occurred_at < v_to
    ORDER BY occurred_at DESC, source, source_id
    LIMIT v_limit
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', source || ':' || source_id,
    'source', source,
    'transaction_type', transaction_type,
    'description', description,
    'provider', provider,
    'reference', reference,
    'provider_receipt', provider_receipt,
    'status', status,
    'amount_kes', amount_kes,
    'occurred_at', occurred_at,
    'is_confirmed', is_confirmed,
    'customer_name', customer_name,
    'customer_email', customer_email,
    'phone_last4', phone_last4,
    'order_reference', order_reference,
    'refunded_kes', refunded_kes
  ) ORDER BY occurred_at DESC), '[]'::jsonb)
  INTO v_rows
  FROM limited;

  RETURN coalesce(v_rows, '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_finance_receipts(timestamptz, timestamptz, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_finance_receipts(timestamptz, timestamptz, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_payments()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT coalesce(jsonb_agg(payment ORDER BY created_at DESC, source), '[]'::jsonb)
  FROM (
    SELECT a.created_at, 'service_quote'::text AS source, jsonb_build_object(
      'source', 'service_quote',
      'reference', a.reference,
      'description', private.service_label(qr.service) || ' - ' || initcap(i.stage)
        || ' (' || trim(to_char(i.percentage, 'FM990')) || '%)',
      'amount_kes', a.amount_kes, 'currency', a.currency, 'status', a.status,
      'channel', a.channel, 'receipt_number', a.receipt_number, 'paid_at', a.paid_at,
      'created_at', a.created_at, 'order_number', co.order_number, 'request_id', qr.id,
      'test_mode', false, 'refunded_kes', coalesce((
        SELECT sum(r.amount_kes) FROM public.payment_refunds r WHERE r.payment_reference = a.reference
      ), 0)
    ) AS payment
    FROM public.service_quote_payment_attempts a
    JOIN public.service_quote_installments i ON i.id = a.installment_id
    JOIN public.service_quotes sq ON sq.id = i.service_quote_id
    JOIN public.quote_requests qr ON qr.id = sq.quote_request_id
    LEFT JOIN public.customer_orders co ON co.id = qr.order_id
    WHERE qr.user_id = (SELECT auth.uid())

    UNION ALL

    SELECT o.created_at, 'movie_shop'::text, jsonb_build_object(
      'source', 'movie_shop', 'reference', o.payment_reference,
      'description', 'Movie Shop - ' || o.product_title,
      'amount_kes', o.amount_kes, 'currency', o.currency, 'status', o.status,
      'channel', ma.channel, 'receipt_number', ma.receipt_number,
      'paid_at', o.paid_at, 'created_at', o.created_at, 'order_number', null,
      'request_id', null, 'test_mode', o.test_mode,
      'fulfillment_status', o.fulfillment_status,
      'refunded_kes', coalesce((
        SELECT sum(r.amount_kes) FROM public.payment_refunds r WHERE r.movie_order_id = o.id
      ), 0)
    )
    FROM public.movie_shop_orders o
    LEFT JOIN LATERAL (
      SELECT a.channel, a.receipt_number
      FROM public.movie_shop_payment_attempts a
      WHERE a.order_id = o.id AND a.status = 'paid'
      ORDER BY a.paid_at DESC NULLS LAST, a.created_at DESC
      LIMIT 1
    ) ma ON true
    WHERE o.user_id = (SELECT auth.uid()) AND o.payment_reference IS NOT NULL

    UNION ALL

    SELECT o.created_at, 'electronics_shop'::text, jsonb_build_object(
      'source', 'electronics_shop',
      'reference', coalesce(a.reference, o.payment_reference),
      'description', 'Venus Shop - ' || o.product_title || ' × ' || o.quantity::text,
      'amount_kes', coalesce(a.amount_kes, o.amount_kes),
      'currency', 'KES',
      'status', o.status,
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
    FROM public.shop_orders o
    LEFT JOIN LATERAL (
      SELECT p.reference, p.amount_kes, p.provider, p.receipt_number, p.paid_at
      FROM public.shop_payment_attempts p
      WHERE p.order_id = o.id
      ORDER BY CASE WHEN p.status = 'paid' THEN 0 ELSE 1 END,
        p.paid_at DESC NULLS LAST, p.created_at DESC
      LIMIT 1
    ) a ON true
    WHERE o.user_id = (SELECT auth.uid()) AND o.payment_reference IS NOT NULL

    UNION ALL

    SELECT i.created_at, 'meeting'::text, jsonb_build_object(
      'source', 'meeting',
      'reference', i.reference,
      'description', 'Host meeting - ' || initcap(i.plan)
        || CASE WHEN i.hours IS NOT NULL THEN ' (' || trim(to_char(i.hours, 'FM990.99')) || ' hours)' ELSE '' END,
      'amount_kes', i.amount_kes,
      'currency', i.currency,
      'status', CASE WHEN i.status IN ('paid', 'consumed') AND i.verified_at IS NOT NULL THEN 'paid' ELSE i.status END,
      'channel', i.provider,
      'receipt_number', i.mpesa_receipt,
      'paid_at', i.verified_at,
      'created_at', i.created_at,
      'order_number', null,
      'request_id', i.meeting_id,
      'test_mode', false,
      'refunded_kes', 0
    )
    FROM public.host_meeting_payment_intents i
    WHERE i.user_id = (SELECT auth.uid()) AND i.amount_kes IS NOT NULL

    UNION ALL

    SELECT p.created_at, 'contract_payment'::text, jsonb_build_object(
      'source', 'contract_payment',
      'reference', coalesce(p.mpesa_receipt, p.checkout_request_id, p.merchant_request_id, p.id::text),
      'description', 'Contract payment',
      'amount_kes', p.amount_kes,
      'currency', 'KES',
      'status', CASE WHEN p.status = 'succeeded' THEN 'paid' ELSE p.status END,
      'channel', p.provider,
      'receipt_number', p.mpesa_receipt,
      'paid_at', CASE WHEN p.status = 'succeeded' THEN p.updated_at ELSE null END,
      'created_at', p.created_at,
      'order_number', null,
      'request_id', p.contract_id,
      'test_mode', false,
      'refunded_kes', 0
    )
    FROM public.payments p
    WHERE p.payer_id = (SELECT auth.uid())
  ) customer_payments;
$function$;

REVOKE ALL ON FUNCTION public.get_my_payments() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_payments() TO authenticated;

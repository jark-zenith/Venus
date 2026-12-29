-- Preserve confirmed order-only receipts when older/imported orders have no payment-attempt row.
-- Normal provider attempts remain the primary row; the fallback is only used when no confirmed attempt exists.
ALTER TABLE public.movie_shop_orders ADD COLUMN IF NOT EXISTS amount_usd numeric(18,2);
ALTER TABLE public.movie_shop_orders ADD COLUMN IF NOT EXISTS fx_rate numeric(18,8);
ALTER TABLE public.movie_shop_orders ADD COLUMN IF NOT EXISTS fx_date date;
ALTER TABLE public.movie_shop_orders ADD COLUMN IF NOT EXISTS fx_status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS amount_usd numeric(18,2);
ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS fx_rate numeric(18,8);
ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS fx_date date;
ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS fx_status text NOT NULL DEFAULT 'pending';

DROP TRIGGER IF EXISTS finance_usd_snapshot ON public.movie_shop_orders;
CREATE TRIGGER finance_usd_snapshot BEFORE INSERT OR UPDATE ON public.movie_shop_orders FOR EACH ROW EXECUTE FUNCTION private.capture_finance_usd_snapshot();
DROP TRIGGER IF EXISTS finance_usd_snapshot ON public.shop_orders;
CREATE TRIGGER finance_usd_snapshot BEFORE INSERT OR UPDATE ON public.shop_orders FOR EACH ROW EXECUTE FUNCTION private.capture_finance_usd_snapshot();

UPDATE public.movie_shop_orders SET status = status WHERE status = 'paid';
UPDATE public.shop_orders SET status = status WHERE status = 'paid';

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
  'movie_shop'::text, o.id::text, 'payment'::text, ('Movie Shop — ' || o.product_title)::text,
  'order'::text, coalesce(o.payment_reference, o.id::text), o.status::text, o.amount_kes::bigint,
  o.paid_at, (o.status = 'paid' AND o.paid_at IS NOT NULL), o.amount_usd::numeric, o.fx_rate::numeric, o.fx_date::date, o.fx_status::text
FROM public.movie_shop_orders o
WHERE NOT o.test_mode AND o.status = 'paid' AND o.paid_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.movie_shop_payment_attempts a WHERE a.order_id = o.id AND a.status = 'paid' AND a.paid_at IS NOT NULL)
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
  'electronics_shop'::text, o.id::text, 'payment'::text, ('Venus Shop — ' || o.product_title)::text,
  'order'::text, coalesce(o.payment_reference, o.id::text), o.status::text, o.amount_kes::bigint,
  o.paid_at, (o.status = 'paid' AND o.paid_at IS NOT NULL), o.amount_usd::numeric, o.fx_rate::numeric, o.fx_date::date, o.fx_status::text
FROM public.shop_orders o
WHERE NOT o.test_mode AND o.status = 'paid' AND o.paid_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.shop_payment_attempts a WHERE a.order_id = o.id AND a.status = 'paid' AND a.paid_at IS NOT NULL)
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

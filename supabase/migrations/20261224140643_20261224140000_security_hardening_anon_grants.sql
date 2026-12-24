-- Remove unnecessary anonymous API privileges from quotation and payment data.
-- The public service catalogue remains readable, but never writable, anonymously.
begin;

revoke all privileges on table public.service_quotes from anon;
revoke all privileges on table public.service_quote_installments from anon;
revoke all privileges on table public.service_quote_payment_attempts from anon;

revoke all privileges on table public.service_catalog from anon;
grant select on table public.service_catalog to anon;

commit;

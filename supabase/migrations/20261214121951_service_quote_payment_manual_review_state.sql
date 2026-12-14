-- Distinguish mismatched Paystack transactions from ordinary failed attempts.
alter table public.service_quote_installments drop constraint service_quote_installments_status_check;
alter table public.service_quote_installments add constraint service_quote_installments_status_check check (status in ('locked','due','link_issued','pending','paid','failed','review_required','cancelled'));
alter table public.service_quote_payment_attempts drop constraint service_quote_payment_attempts_status_check;
alter table public.service_quote_payment_attempts add constraint service_quote_payment_attempts_status_check check (status in ('pending','paid','failed','abandoned','review_required'));

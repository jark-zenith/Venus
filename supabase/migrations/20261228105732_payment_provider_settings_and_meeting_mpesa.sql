-- Provider controls and M-Pesa meeting FX snapshot.
create table if not exists public.payment_provider_settings (
  provider text primary key check (provider in ('paystack', 'mpesa')),
  enabled boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.payment_provider_settings (provider, enabled)
values ('paystack', true), ('mpesa', true)
on conflict (provider) do nothing;
alter table public.payment_provider_settings enable row level security;
create policy "Admins read payment provider settings"
  on public.payment_provider_settings for select to authenticated
  using ((select private.is_admin()));
create policy "Admins manage payment provider settings"
  on public.payment_provider_settings for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

alter table public.host_meeting_payment_intents
  add column if not exists amount_kes integer,
  add column if not exists fx_rate numeric(18, 8),
  add column if not exists fx_date date,
  add column if not exists phone_last4 text,
  add column if not exists merchant_request_id text,
  add column if not exists checkout_request_id text,
  add column if not exists mpesa_receipt text;
create unique index if not exists host_meeting_payment_intents_checkout_request_uidx
  on public.host_meeting_payment_intents (checkout_request_id)
  where checkout_request_id is not null;


alter table public.service_quote_payment_attempts
  add column if not exists checkout_request_id text,
  add column if not exists merchant_request_id text,
  add column if not exists phone_last4 text;
create unique index if not exists service_quote_payment_attempts_checkout_request_uidx
  on public.service_quote_payment_attempts (checkout_request_id)
  where checkout_request_id is not null;


alter table public.host_meeting_payment_intents
  drop constraint if exists host_meeting_payment_intents_provider_check;
alter table public.host_meeting_payment_intents
  add constraint host_meeting_payment_intents_provider_check
  check (provider in ('paystack', 'mpesa'));

alter table public.service_quote_payment_attempts
  drop constraint if exists service_quote_payment_attempts_provider_check;
alter table public.service_quote_payment_attempts
  add constraint service_quote_payment_attempts_provider_check
  check (provider in ('paystack', 'mpesa'));

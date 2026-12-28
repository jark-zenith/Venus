-- Remove redundant permissive SELECT policy and index the provider audit foreign key.
drop policy if exists "Admins read payment provider settings" on public.payment_provider_settings;
create index if not exists payment_provider_settings_updated_by_idx
  on public.payment_provider_settings (updated_by);

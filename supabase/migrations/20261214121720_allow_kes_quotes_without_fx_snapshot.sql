-- USD/FX values are informational; a valid KES quote must not depend on an external FX provider.
alter table public.service_quotes alter column total_usd drop not null;
alter table public.service_quotes alter column fx_rate drop not null;
alter table public.service_quotes alter column fx_date drop not null;

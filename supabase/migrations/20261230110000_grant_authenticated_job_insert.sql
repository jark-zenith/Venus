-- Existing RLS policy limits job creation to active client accounts.
-- Authenticated clients also need the table-level INSERT privilege to reach that policy.
grant insert on table public.jobs to authenticated;

-- The existing client RLS policy controls which job rows may be inserted.
-- Grant the SQL table privilege required for that policy to be evaluated.
grant insert on table public.jobs to authenticated;

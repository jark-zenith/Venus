-- The public quote form only inserts customer-supplied request fields.
-- Keep created_at, status, user_id and admin_notes under database control.
revoke insert on table public.quote_requests from anon, authenticated;
grant insert (name, email, phone, company, service, budget_range, timeline, details)
  on table public.quote_requests to anon, authenticated;

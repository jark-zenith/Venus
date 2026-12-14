-- Restrict public quote inserts to customer-supplied request fields.
-- Timestamp, status, user_id and admin_notes remain database-controlled.
revoke insert on table public.quote_requests from anon, authenticated;
grant insert (name, email, phone, company, service, budget_range, timeline, details)
  on table public.quote_requests to anon, authenticated;

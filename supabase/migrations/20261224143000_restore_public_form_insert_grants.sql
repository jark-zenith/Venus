-- Restore anonymous INSERT privileges for the two public forms.
-- RLS remains the authority: only new, unassigned submissions with no admin notes pass.
begin;

grant insert on table public.quote_requests to anon;
grant insert on table public.visitor_messages to anon;

commit;

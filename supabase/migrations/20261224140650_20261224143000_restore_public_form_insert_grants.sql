-- Restore anonymous INSERT privileges for the two public forms.
-- RLS remains the authority: only new, unassigned quote requests without
-- server-owned order/package snapshots may be submitted by public visitors.
begin;

drop policy if exists "Anyone can request a quote" on public.quote_requests;
create policy "Anyone can request a quote"
  on public.quote_requests
  for insert
  to anon, authenticated
  with check (
    status = 'new'
    and (user_id is null or user_id = (select auth.uid()))
    and admin_notes is null
    and order_id is null
    and package_name is null
    and package_price_kes is null
    and billing_period is null
  );

grant insert on table public.quote_requests to anon;
grant insert on table public.visitor_messages to anon;

commit;

drop policy if exists "Anyone can request a quote" on public.quote_requests;
create policy "Anyone can request a quote"
  on public.quote_requests
  for insert
  to anon, authenticated
  with check (
    status = 'new'
    and (user_id is null or user_id = auth.uid())
    and admin_notes is null
  );

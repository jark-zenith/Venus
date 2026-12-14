-- Anonymous visitors can read active catalog entries without private-schema function access.
drop policy if exists "Public read active service catalog" on public.service_catalog;
create policy "Public read active service catalog"
  on public.service_catalog for select to anon, authenticated
  using (is_active);

-- Keep public and authenticated showcase reads in separate, non-overlapping policies.
drop policy if exists "Public can view active homepage showcase" on public.hero_showcase_items;
drop policy if exists "Venus admins manage homepage showcase" on public.hero_showcase_items;

create policy "Public can view active homepage showcase"
  on public.hero_showcase_items for select to anon
  using (is_active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()));

create policy "Authenticated users and admins read homepage showcase"
  on public.hero_showcase_items for select to authenticated
  using (
    (is_active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()))
    or (select private.is_admin())
  );

create policy "Venus admins insert homepage showcase"
  on public.hero_showcase_items for insert to authenticated
  with check ((select private.is_admin()));

create policy "Venus admins update homepage showcase"
  on public.hero_showcase_items for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "Venus admins delete homepage showcase"
  on public.hero_showcase_items for delete to authenticated
  using ((select private.is_admin()));

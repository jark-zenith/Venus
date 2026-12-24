-- Refine Shop product read policies and index enquiry foreign keys.
begin;

drop policy if exists "Public read published shop products" on public.shop_products;
drop policy if exists "Admins manage shop products" on public.shop_products;

create policy "Anon read published shop products"
  on public.shop_products for select to anon
  using (is_published = true);

create policy "Authenticated read published or admin shop products"
  on public.shop_products for select to authenticated
  using (is_published = true or (select private.is_admin()));

create policy "Admins insert shop products"
  on public.shop_products for insert to authenticated
  with check ((select private.is_admin()));

create policy "Admins update shop products"
  on public.shop_products for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "Admins delete shop products"
  on public.shop_products for delete to authenticated
  using ((select private.is_admin()));

create index if not exists shop_product_enquiries_product_id_idx
  on public.shop_product_enquiries (product_id);
create index if not exists shop_product_enquiries_user_id_idx
  on public.shop_product_enquiries (user_id);
create index if not exists movie_shop_enquiries_product_id_idx
  on public.movie_shop_enquiries (product_id);
create index if not exists movie_shop_enquiries_user_id_idx
  on public.movie_shop_enquiries (user_id);

commit;

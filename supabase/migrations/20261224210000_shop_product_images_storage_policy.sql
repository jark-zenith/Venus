begin;

drop policy if exists "Venus admins manage shop product images" on storage.objects;

create policy "Venus admins manage shop product images"
on storage.objects
for all
to authenticated
using (
  bucket_id = 'shop-product-images'
  and (select private.is_admin())
)
with check (
  bucket_id = 'shop-product-images'
  and (select private.is_admin())
);

commit;

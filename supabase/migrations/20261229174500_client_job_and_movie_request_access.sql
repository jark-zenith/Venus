-- Client job briefs and authenticated movie requests
alter table public.jobs add column if not exists required_skills text[] not null default '{}'::text[];
alter table public.jobs add column if not exists deadline date;

-- Movie requests must come from an authenticated account. Existing enquiry records are preserved.
drop policy if exists "Public submit movie shop enquiries" on public.movie_shop_enquiries;
create policy "Signed-in customers submit movie shop enquiries"
on public.movie_shop_enquiries for insert to authenticated
with check (
  status = 'new'
  and admin_notes is null
  and user_id = (select auth.uid())
  and (product_id is null or exists (
    select 1 from public.movie_shop_products p
    where p.id = movie_shop_enquiries.product_id
      and p.is_published = true
      and p.is_test_only = false
  ))
);

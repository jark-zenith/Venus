begin;

drop policy if exists "Public read published movie shop products" on public.movie_shop_products;
create policy "Public read published non-test movie shop products"
  on public.movie_shop_products
  for select
  to anon, authenticated
  using (is_published = true and is_test_only = false);

drop policy if exists "Public submit movie shop enquiries" on public.movie_shop_enquiries;
create policy "Public submit movie shop enquiries"
  on public.movie_shop_enquiries
  for insert
  to anon, authenticated
  with check (
    status = 'new'
    and admin_notes is null
    and (user_id is null or user_id = (select auth.uid()))
    and exists (
      select 1
      from public.movie_shop_products p
      where p.id = movie_shop_enquiries.product_id
        and p.is_published = true
        and p.is_test_only = false
    )
  );

create index if not exists shop_product_enquiries_email_created_at_idx
  on public.shop_product_enquiries (lower(customer_email), created_at desc);
create index if not exists shop_product_enquiries_created_at_idx
  on public.shop_product_enquiries (created_at desc);
create index if not exists movie_shop_enquiries_email_created_at_idx
  on public.movie_shop_enquiries (lower(customer_email), created_at desc);
create index if not exists movie_shop_enquiries_created_at_idx
  on public.movie_shop_enquiries (created_at desc);

create or replace function private.throttle_shop_product_enquiries()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (
    select count(*) from public.shop_product_enquiries
    where lower(customer_email) = lower(new.customer_email)
      and created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception 'Too many product enquiries for this email. Please try again later.';
  end if;

  if (
    select count(*) from public.shop_product_enquiries
    where created_at > now() - interval '1 minute'
  ) >= 30 then
    raise exception 'Venus is receiving many product enquiries. Please try again shortly.';
  end if;

  return new;
end;
$$;

create or replace function private.throttle_movie_shop_enquiries()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (
    select count(*) from public.movie_shop_enquiries
    where lower(customer_email) = lower(new.customer_email)
      and created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception 'Too many movie enquiries for this email. Please try again later.';
  end if;

  if (
    select count(*) from public.movie_shop_enquiries
    where created_at > now() - interval '1 minute'
  ) >= 30 then
    raise exception 'Venus is receiving many movie enquiries. Please try again shortly.';
  end if;

  return new;
end;
$$;

revoke all on function private.throttle_shop_product_enquiries() from public, anon, authenticated;
revoke all on function private.throttle_movie_shop_enquiries() from public, anon, authenticated;
grant execute on function private.throttle_shop_product_enquiries() to service_role;
grant execute on function private.throttle_movie_shop_enquiries() to service_role;

drop trigger if exists shop_product_enquiries_throttle on public.shop_product_enquiries;
create trigger shop_product_enquiries_throttle
  before insert on public.shop_product_enquiries
  for each row execute function private.throttle_shop_product_enquiries();

drop trigger if exists movie_shop_enquiries_throttle on public.movie_shop_enquiries;
create trigger movie_shop_enquiries_throttle
  before insert on public.movie_shop_enquiries
  for each row execute function private.throttle_movie_shop_enquiries();

commit;

-- Venus Movie Shop catalogue, admin-managed posters, and Paystack order records.
-- The first listing is a test-only item: no movie file is delivered and checkout
-- is accepted only through a dedicated Paystack test secret.

create table if not exists public.movie_shop_products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (length(trim(title)) between 1 and 160),
  product_type text not null default 'movie' check (product_type in ('movie', 'season')),
  release_year smallint check (release_year between 1888 and 2100),
  synopsis text not null default '',
  genres text[] not null default '{}',
  runtime_minutes smallint check (runtime_minutes is null or runtime_minutes between 1 and 600),
  age_rating text,
  poster_path text,
  trailer_url text check (trailer_url is null or trailer_url ~ '^https://'),
  price_kes integer not null check (price_kes >= 3),
  episode_count smallint,
  is_published boolean not null default false,
  is_test_only boolean not null default false,
  rights_confirmed boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint movie_shop_product_type_details check (
    (product_type = 'movie' and episode_count is null) or
    (product_type = 'season' and episode_count is not null and episode_count between 1 and 200)
  ),
  constraint movie_shop_published_rights check (
    not is_published or is_test_only or rights_confirmed
  )
);

create table if not exists public.movie_shop_orders (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.movie_shop_products(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  customer_email text not null,
  product_title text not null,
  product_type text not null check (product_type in ('movie', 'season')),
  amount_kes integer not null check (amount_kes >= 3),
  currency text not null default 'KES' check (currency = 'KES'),
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'cancelled', 'review_required')),
  test_mode boolean not null default true,
  payment_reference text unique,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.movie_shop_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.movie_shop_orders(id) on delete cascade,
  provider text not null default 'paystack' check (provider = 'paystack'),
  reference text not null unique,
  amount_kes integer not null check (amount_kes >= 3),
  currency text not null default 'KES' check (currency = 'KES'),
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'abandoned', 'review_required')),
  authorization_url text,
  transaction_id numeric(20,0),
  channel text,
  receipt_number text,
  gateway_response text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists movie_shop_products_public_idx
  on public.movie_shop_products (is_published, created_at desc);
create index if not exists movie_shop_orders_user_idx
  on public.movie_shop_orders (user_id, created_at desc);
create index if not exists movie_shop_orders_status_idx
  on public.movie_shop_orders (status, created_at desc);
create index if not exists movie_shop_payment_attempts_order_idx
  on public.movie_shop_payment_attempts (order_id, created_at desc);

create or replace function private.touch_movie_shop_updated_at()
returns trigger language plpgsql set search_path = pg_catalog
as $$ begin new.updated_at := now(); return new; end $$;

drop trigger if exists movie_shop_products_touch on public.movie_shop_products;
create trigger movie_shop_products_touch before update on public.movie_shop_products
for each row execute function private.touch_movie_shop_updated_at();
drop trigger if exists movie_shop_orders_touch on public.movie_shop_orders;
create trigger movie_shop_orders_touch before update on public.movie_shop_orders
for each row execute function private.touch_movie_shop_updated_at();
drop trigger if exists movie_shop_payment_attempts_touch on public.movie_shop_payment_attempts;
create trigger movie_shop_payment_attempts_touch before update on public.movie_shop_payment_attempts
for each row execute function private.touch_movie_shop_updated_at();

alter table public.movie_shop_products enable row level security;
alter table public.movie_shop_orders enable row level security;
alter table public.movie_shop_payment_attempts enable row level security;

revoke all on public.movie_shop_products, public.movie_shop_orders, public.movie_shop_payment_attempts from public, anon, authenticated;
grant select on public.movie_shop_products to anon, authenticated;
grant insert, update, delete on public.movie_shop_products to authenticated;
grant select on public.movie_shop_orders, public.movie_shop_payment_attempts to authenticated;

 drop policy if exists "Public read published movie shop products" on public.movie_shop_products;
create policy "Public read published movie shop products"
  on public.movie_shop_products for select to anon, authenticated using (is_published);
drop policy if exists "Admins manage movie shop products" on public.movie_shop_products;
create policy "Admins manage movie shop products"
  on public.movie_shop_products for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
drop policy if exists "Customers and admins read movie shop orders" on public.movie_shop_orders;
create policy "Customers and admins read movie shop orders"
  on public.movie_shop_orders for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
drop policy if exists "Admins read movie shop payment attempts" on public.movie_shop_payment_attempts;
create policy "Admins read movie shop payment attempts"
  on public.movie_shop_payment_attempts for select to authenticated
  using ((select private.is_admin()));

-- Posters are public display assets; uploads and object listing remain admin-only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('movie-posters', 'movie-posters', true, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Admins list movie shop posters" on storage.objects;
create policy "Admins list movie shop posters" on storage.objects
  for select to authenticated using (bucket_id = 'movie-posters' and (select private.is_admin()));
drop policy if exists "Admins upload movie shop posters" on storage.objects;
create policy "Admins upload movie shop posters" on storage.objects
  for insert to authenticated with check (bucket_id = 'movie-posters' and (select private.is_admin()));
drop policy if exists "Admins update movie shop posters" on storage.objects;
create policy "Admins update movie shop posters" on storage.objects
  for update to authenticated using (bucket_id = 'movie-posters' and (select private.is_admin()))
  with check (bucket_id = 'movie-posters' and (select private.is_admin()));
drop policy if exists "Admins delete movie shop posters" on storage.objects;
create policy "Admins delete movie shop posters" on storage.objects
  for delete to authenticated using (bucket_id = 'movie-posters' and (select private.is_admin()));

insert into public.movie_shop_products
  (slug, title, product_type, release_year, synopsis, genres, runtime_minutes,
   age_rating, poster_path, trailer_url, price_kes, is_published, is_test_only, rights_confirmed)
values
  ('rise-of-the-guardians-2012', 'Rise of the Guardians', 'movie', 2012,
   'A group of legendary protectors join forces to defend children’s hopes and dreams when a dark threat puts them at risk.',
   array['Animation', 'Family', 'Fantasy'], 97, 'PG',
   'rise-of-the-guardians-2012.jpeg', 'https://www.youtube.com/watch?v=aPLiBxhoug0',
   30, true, true, false)
on conflict (slug) do nothing;

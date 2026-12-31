-- The launch clock. Anyone may read it. It returns the server's own time, the opening time and whether the public may enter now,
-- so the countdown never has to trust a visitor's device. It changes nothing and grants no access by itself.
create function public.city_launch() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('now', floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'opens_at', floor(extract(epoch from s.opens_at) * 1000)::bigint, 'open', s.public_open and now() >= s.opens_at)
  from public.city_settings s limit 1
$$;
revoke all on function public.city_launch() from public;
grant execute on function public.city_launch() to anon, authenticated;

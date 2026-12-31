-- One login for Venus Work and Venus City. Venus Work proves who someone is; this table remembers which city account is theirs.
-- Written only by the city-login function and by SQL. The city owner's row is always added by hand, never matched by email.
create table public.identity_links (
  venus_user_id uuid primary key,
  user_id uuid not null unique references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(), last_sign_in_at timestamptz not null default now()
);
alter table public.identity_links enable row level security;
revoke all on public.identity_links from public, anon, authenticated;
grant select, insert, update on public.identity_links to service_role;

create function private.email_may_enter(p_email text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.city_access where email = lower(btrim(p_email))) or exists (select 1 from public.city_settings s where s.public_open and now() >= s.opens_at)
$$;
-- What city-login should do for a verified Venus Work user: 'linked', 'claim' (a city account with this address exists), 'create' or 'waiting'.
create function public.login_plan(p_venus uuid, p_email text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid; e text;
begin
  select l.user_id, u.email into v, e from public.identity_links l join auth.users u on u.id = l.user_id where l.venus_user_id = p_venus;
  if found then
    if not private.user_has_access(v) then return jsonb_build_object('plan', 'waiting', 'locked', exists (select 1 from public.account_locks where user_id = v)); end if;
    update public.identity_links set last_sign_in_at = now() where venus_user_id = p_venus;
    return jsonb_build_object('plan', 'linked', 'user_id', v, 'email', e, 'is_admin', exists (select 1 from public.city_admins where user_id = v));
  end if;
  select id, email into v, e from auth.users where lower(email) = lower(btrim(p_email));
  if found then
    if exists (select 1 from public.city_admins where user_id = v) or exists (select 1 from public.identity_links where user_id = v) then return jsonb_build_object('plan', 'refused'); end if;
    if exists (select 1 from public.account_locks where user_id = v) then return jsonb_build_object('plan', 'waiting', 'locked', true); end if;
    if not private.email_may_enter(p_email) then return jsonb_build_object('plan', 'waiting'); end if;
    return jsonb_build_object('plan', 'claim', 'user_id', v, 'email', e);
  end if;
  return jsonb_build_object('plan', case when private.email_may_enter(p_email) then 'create' else 'waiting' end);
end $$;

-- ---------- Profiles
alter table public.profiles add column username text unique check (username ~ '^[a-z0-9_]{3,20}$'), add column bio text not null default '' check (char_length(bio) <= 300),
  add column country text check (country ~ '^[A-Z]{2}$'), add column avatar_path text check (char_length(avatar_path) <= 120), add column public_profile boolean not null default true;
drop policy "players see player cards" on public.profiles;
create policy "players see player cards" on public.profiles for select to authenticated using (id = (select auth.uid()) or (select private.is_admin()) or ((select private.has_access()) and public_profile));

create function public.save_profile(p_display_name text, p_username text, p_bio text, p_country text, p_public boolean, p_preferences jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_user(); u text := nullif(lower(btrim(coalesce(p_username, ''))), ''); n text := private.clean_name(p_display_name, 40);
begin
  perform private.assert_name_allowed(n);
  if u is not null then
    if u !~ '^[a-z0-9_]{3,20}$' then raise exception 'Use 3 to 20 small letters, numbers or _ for your username' using errcode = '22023'; end if;
    perform private.assert_name_allowed(u);
  end if;
  update public.profiles set display_name = n, username = u, bio = btrim(coalesce(p_bio, '')), country = nullif(upper(btrim(coalesce(p_country, ''))), ''), public_profile = coalesce(p_public, true) where id = v;
  update public.profile_private set preferences = preferences || coalesce(p_preferences, '{}') where user_id = v;
exception when unique_violation then raise exception 'That username is taken' using errcode = '23505';
end $$;
-- The picture must sit in the User's own folder.
create function public.set_avatar(p_path text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_user();
begin
  if p_path is not null and p_path !~ ('^' || v || '/[a-z0-9-]{1,60}\.(webp|jpg|png)$') then raise exception 'Picture not accepted' using errcode = '22023'; end if;
  update public.profiles set avatar_path = p_path where id = v;
end $$;
create function public.my_profile() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'bio', p.bio, 'country', p.country, 'avatar_path', p.avatar_path, 'public_profile', p.public_profile,
    'created_at', p.created_at, 'preferences', x.preferences,
    'status', case when exists (select 1 from public.account_locks l where l.user_id = p.id) then 'Locked' when private.is_unlimited(p.id) then 'City owner' else 'Active' end,
    'stats', jsonb_build_object('buildings', (select count(*) from public.buildings where owner_id = p.id), 'businesses', (select count(*) from public.enterprises where owner_id = p.id),
      'rides', (select count(*) from public.purchases where user_id = p.id and kind = 'travel'), 'purchases', (select count(*) from public.purchases where user_id = p.id)))
  from public.profiles p join public.profile_private x on x.user_id = p.id where p.id = auth.uid()
$$;
-- Wallet totals come from the ledger, so they always agree with the history.
create function public.my_wallet() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('balance', coalesce((select balance from public.wallets where user_id = auth.uid()), 0),
    'topped_up', coalesce(sum(amount) filter (where kind = 'topup'), 0), 'granted', coalesce(sum(amount) filter (where kind = 'grant'), 0), 'refunded', coalesce(sum(amount) filter (where kind = 'refund'), 0),
    'spent', coalesce(-sum(amount) filter (where amount < 0), 0)) from public.wallet_ledger where user_id = auth.uid()
$$;

revoke all on function private.email_may_enter(text), public.login_plan(uuid,text), public.save_profile(text,text,text,text,boolean,jsonb), public.set_avatar(text), public.my_profile(), public.my_wallet() from public, anon, authenticated;
grant execute on function public.login_plan(uuid,text) to service_role;
grant execute on function public.save_profile(text,text,text,text,boolean,jsonb), public.set_avatar(text), public.my_profile(), public.my_wallet() to authenticated;

-- Profile pictures: a small private bucket. Each User can write only inside their own folder.
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('avatars', 'avatars', false, 262144, array['image/webp','image/jpeg','image/png']) on conflict (id) do nothing;
    execute $p$create policy "city pictures: visitors read" on storage.objects for select to authenticated using (bucket_id = 'avatars' and (select private.has_access()))$p$;
    execute $p$create policy "city pictures: own folder add" on storage.objects for insert to authenticated with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.has_access()))$p$;
    execute $p$create policy "city pictures: own folder remove" on storage.objects for delete to authenticated using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  end if;
end $$;

-- Venus team applications are separate from client and independent-freelancer accounts.
create table if not exists public.venus_team_applications (
  user_id uuid primary key references auth.users(id) on delete cascade,
  first_name text not null check (char_length(btrim(first_name)) between 1 and 80),
  last_name text not null check (char_length(btrim(last_name)) between 1 and 80),
  email text not null check (char_length(email) <= 320),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  review_note text check (review_note is null or char_length(review_note) <= 500),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id)
);
alter table public.venus_team_applications enable row level security;
revoke all on public.venus_team_applications from public, anon, authenticated;
grant select on public.venus_team_applications to authenticated;
grant update (status, review_note, reviewed_at, reviewed_by) on public.venus_team_applications to authenticated;
create policy "Applicants and admins read team applications"
  on public.venus_team_applications for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "Admins review team applications"
  on public.venus_team_applications for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create or replace function private.handle_new_venus_user()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_provider text := lower(coalesce(new.raw_app_meta_data ->> 'provider', 'email'));
  v_full_name text := btrim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''));
  v_account_type text := lower(coalesce(new.raw_user_meta_data ->> 'account_type', ''));
  v_first_name text := btrim(coalesce(new.raw_user_meta_data ->> 'first_name', new.raw_user_meta_data ->> 'given_name', nullif(split_part(v_full_name, ' ', 1), '')));
  v_last_name text := btrim(coalesce(new.raw_user_meta_data ->> 'last_name', new.raw_user_meta_data ->> 'family_name', nullif(btrim(regexp_replace(v_full_name, '^\\S+\\s*', '')), '')));
begin
  if v_account_type not in ('client', 'freelancer', 'team_applicant') then
    if v_provider = 'google' and v_account_type = '' then v_account_type := null;
    else raise exception 'A valid Venus account type is required'; end if;
  end if;
  if v_provider <> 'google' and (
    char_length(coalesce(v_first_name, '')) not between 1 and 80
    or char_length(coalesce(v_last_name, '')) not between 1 and 80
  ) then raise exception 'A first name and last name are required'; end if;
  if v_first_name is not null then v_first_name := left(v_first_name, 80); end if;
  if v_last_name is not null then v_last_name := left(v_last_name, 80); end if;
  insert into public.profiles (id, first_name, last_name, account_type)
  values (new.id, nullif(v_first_name, ''), nullif(v_last_name, ''), case when v_account_type = 'team_applicant' then null else nullif(v_account_type, '') end);
  if v_account_type = 'team_applicant' then
    insert into public.venus_team_applications (user_id, first_name, last_name, email)
    values (new.id, coalesce(nullif(v_first_name, ''), 'Google'), coalesce(nullif(v_last_name, ''), 'User'), new.email)
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$function$;

create or replace function public.complete_venus_oauth_profile(p_account_type text)
returns void language plpgsql security definer set search_path = ''
as $function$
declare v_user_id uuid := auth.uid(); v_provider text;
begin
  if v_user_id is null then raise exception 'Authentication is required'; end if;
  if p_account_type is distinct from 'client' then raise exception 'Choose a valid Venus account type'; end if;
  select u.raw_app_meta_data ->> 'provider' into v_provider from auth.users as u where u.id = v_user_id;
  if v_provider <> 'google' then raise exception 'This profile completion flow is only for Google accounts'; end if;
  update public.profiles set account_type = p_account_type, updated_at = now()
   where id = v_user_id and account_type is null;
  if not found then raise exception 'This Venus profile is already complete or does not exist'; end if;
end;
$function$;

create or replace function public.submit_venus_team_application()
returns void language plpgsql security definer set search_path = ''
as $function$
declare v_user_id uuid := auth.uid(); v_user auth.users%rowtype; v_profile public.profiles%rowtype;
begin
  if v_user_id is null then raise exception 'Authentication is required'; end if;
  select * into v_user from auth.users where id = v_user_id;
  select * into v_profile from public.profiles where id = v_user_id;
  if v_user.raw_app_meta_data ->> 'provider' is distinct from 'google' then
    raise exception 'This application flow is only for Google accounts';
  end if;
  if v_profile.account_type is not null then raise exception 'This profile already has an account type'; end if;
  insert into public.venus_team_applications(user_id,first_name,last_name,email)
  values(v_user_id,coalesce(v_profile.first_name,'Google'),coalesce(v_profile.last_name,'User'),v_user.email)
  on conflict(user_id) do nothing;
end;
$function$;
revoke all on function public.submit_venus_team_application() from public, anon;
grant execute on function public.submit_venus_team_application() to authenticated;

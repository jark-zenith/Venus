alter table public.profiles
  alter column first_name drop not null,
  alter column last_name drop not null,
  alter column account_type drop not null;

create or replace function private.handle_new_venus_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_provider text := lower(coalesce(new.raw_app_meta_data ->> 'provider', 'email'));
  v_full_name text := btrim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''));
  v_account_type text := lower(coalesce(new.raw_user_meta_data ->> 'account_type', ''));
  v_first_name text := btrim(coalesce(
    new.raw_user_meta_data ->> 'first_name',
    new.raw_user_meta_data ->> 'given_name',
    nullif(split_part(v_full_name, ' ', 1), '')
  ));
  v_last_name text := btrim(coalesce(
    new.raw_user_meta_data ->> 'last_name',
    new.raw_user_meta_data ->> 'family_name',
    nullif(btrim(regexp_replace(v_full_name, '^\S+\s*', '')), '')
  ));
begin
  if v_provider = 'google' and v_account_type = '' then
    v_account_type := null;
  elsif v_account_type not in ('client', 'freelancer') then
    raise exception 'A valid Venus account type is required';
  end if;

  if v_provider <> 'google' and (
    char_length(coalesce(v_first_name, '')) not between 1 and 80
    or char_length(coalesce(v_last_name, '')) not between 1 and 80
  ) then
    raise exception 'A first name and last name are required';
  end if;

  if v_first_name is not null and char_length(v_first_name) > 80 then
    v_first_name := left(v_first_name, 80);
  end if;
  if v_last_name is not null and char_length(v_last_name) > 80 then
    v_last_name := left(v_last_name, 80);
  end if;

  insert into public.profiles (id, first_name, last_name, account_type)
  values (new.id, nullif(v_first_name, ''), nullif(v_last_name, ''), nullif(v_account_type, ''));

  return new;
end;
$function$;

create or replace function public.complete_venus_oauth_profile(p_account_type text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_provider text;
begin
  if v_user_id is null then
    raise exception 'Authentication is required';
  end if;

  if p_account_type not in ('client', 'freelancer') then
    raise exception 'Choose a valid Venus account type';
  end if;

  select u.raw_app_meta_data ->> 'provider'
    into v_provider
    from auth.users as u
   where u.id = v_user_id;

  if v_provider <> 'google' then
    raise exception 'This profile completion flow is only for Google accounts';
  end if;

  update public.profiles
     set account_type = p_account_type,
         updated_at = now()
   where id = v_user_id
     and account_type is null;

  if not found then
    raise exception 'This Venus profile is already complete or does not exist';
  end if;
end;
$function$;

revoke all on function public.complete_venus_oauth_profile(text) from public;
revoke all on function public.complete_venus_oauth_profile(text) from anon;
grant execute on function public.complete_venus_oauth_profile(text) to authenticated;

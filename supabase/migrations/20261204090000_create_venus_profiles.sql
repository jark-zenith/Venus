create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon, authenticated;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  first_name text not null check (char_length(btrim(first_name)) between 1 and 80),
  last_name text not null check (char_length(btrim(last_name)) between 1 and 80),
  account_type text not null check (account_type in ('client', 'freelancer')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

revoke all on table public.profiles from public, anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (first_name, last_name) on table public.profiles to authenticated;

create policy "Users can read their own profile"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "Users can update their own name"
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create function private.handle_new_venus_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_account_type text := lower(coalesce(new.raw_user_meta_data ->> 'account_type', ''));
  v_first_name text := btrim(coalesce(new.raw_user_meta_data ->> 'first_name', ''));
  v_last_name text := btrim(coalesce(new.raw_user_meta_data ->> 'last_name', ''));
begin
  if v_account_type not in ('client', 'freelancer') then
    raise exception 'A valid Venus account type is required';
  end if;

  if char_length(v_first_name) not between 1 and 80
     or char_length(v_last_name) not between 1 and 80 then
    raise exception 'A first name and last name are required';
  end if;

  insert into public.profiles (id, first_name, last_name, account_type)
  values (new.id, v_first_name, v_last_name, v_account_type);

  return new;
end;
$function$;

revoke all on function private.handle_new_venus_user() from public, anon, authenticated;

create trigger on_venus_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_venus_user();

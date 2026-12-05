create table if not exists public.client_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  company_name text check (company_name is null or char_length(btrim(company_name)) <= 120),
  company_website text check (company_website is null or char_length(company_website) <= 500),
  industry text check (industry is null or char_length(btrim(industry)) <= 80),
  company_size text check (company_size is null or company_size in ('solo','2-10','11-50','51-200','201-500','500+')),
  location text check (location is null or char_length(btrim(location)) <= 120),
  about text check (about is null or char_length(about) <= 2000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.freelancer_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  headline text check (headline is null or char_length(btrim(headline)) <= 120),
  bio text check (bio is null or char_length(btrim(bio)) <= 3000),
  location text check (location is null or char_length(btrim(location)) <= 120),
  hourly_rate_kes integer check (hourly_rate_kes is null or hourly_rate_kes between 0 and 10000000),
  skills text[] not null default '{}', portfolio_url text check (portfolio_url is null or char_length(portfolio_url) <= 500),
  availability text not null default 'available' check (availability in ('available','limited','unavailable')),
  years_experience smallint check (years_experience is null or years_experience between 0 and 60),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint freelancer_skills_limit check (cardinality(skills) <= 30)
);
alter table public.client_profiles enable row level security; alter table public.freelancer_profiles enable row level security;
revoke all on table public.client_profiles from anon, public; revoke all on table public.freelancer_profiles from anon, public;
grant select, insert, update on table public.client_profiles to authenticated; grant select, insert, update on table public.freelancer_profiles to authenticated;
create policy "Clients read own client profile" on public.client_profiles for select to authenticated using (user_id = (select auth.uid()));
create policy "Clients create own client profile" on public.client_profiles for insert to authenticated with check (user_id = (select auth.uid()) and (select private.account_type()) = 'client' and (select private.is_active()));
create policy "Clients update own client profile" on public.client_profiles for update to authenticated using (user_id = (select auth.uid()) and (select private.account_type()) = 'client' and (select private.is_active())) with check (user_id = (select auth.uid()) and (select private.account_type()) = 'client' and (select private.is_active()));
create policy "Freelancers read own freelancer profile" on public.freelancer_profiles for select to authenticated using (user_id = (select auth.uid()));
create policy "Freelancers create own freelancer profile" on public.freelancer_profiles for insert to authenticated with check (user_id = (select auth.uid()) and (select private.account_type()) = 'freelancer' and (select private.is_active()));
create policy "Freelancers update own freelancer profile" on public.freelancer_profiles for update to authenticated using (user_id = (select auth.uid()) and (select private.account_type()) = 'freelancer' and (select private.is_active())) with check (user_id = (select auth.uid()) and (select private.account_type()) = 'freelancer' and (select private.is_active()));
create trigger client_profiles_touch before update on public.client_profiles for each row execute function private.touch_updated_at();
create trigger freelancer_profiles_touch before update on public.freelancer_profiles for each row execute function private.touch_updated_at();
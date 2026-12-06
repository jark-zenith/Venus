-- Freelancer verification + agreement consent, and quote requests for Venus Digital Solutions.
-- (Applied to the live project as 20261206xxxxxx freelancer_verification_and_digital_solutions_quotes.)
alter table public.consents drop constraint consents_doc_check;
alter table public.consents add constraint consents_doc_check check (doc in ('terms','privacy','cookies','freelancer_agreement'));

alter table public.account_status add column review_note text check (review_note is null or char_length(review_note) <= 500);
grant update (review_note) on public.account_status to authenticated; -- only admins pass the UPDATE policy

create function private.verification_status() returns text language sql stable security definer set search_path = ''
as $$ select verification_status from public.account_status where user_id = (select auth.uid()) $$;
create function private.is_verified_freelancer() returns boolean language sql stable security definer set search_path = ''
as $$ select exists (
         select 1 from public.profiles p join public.account_status s on s.user_id = p.id
          where p.id = (select auth.uid()) and p.account_type = 'freelancer' and s.verification_status = 'verified' and not s.is_suspended)
       and exists (select 1 from public.consents c where c.user_id = (select auth.uid()) and c.doc = 'freelancer_agreement') $$;
revoke all on function private.verification_status(), private.is_verified_freelancer() from public, anon;
grant execute on function private.verification_status(), private.is_verified_freelancer() to authenticated;

-- Only verified freelancers who accepted the Freelancer Agreement can submit proposals.
drop policy "Freelancers submit proposals" on public.proposals;
create policy "Verified freelancers submit proposals" on public.proposals for insert to authenticated
  with check (freelancer_id = (select auth.uid()) and (select private.is_verified_freelancer())
              and exists (select 1 from public.jobs j where j.id = job_id and j.status = 'open'));

create table public.freelancer_applications (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  phone text not null check (phone ~ '^\+?[0-9]{9,15}$'),
  county text not null check (char_length(btrim(county)) between 2 and 60),
  id_document_path text not null check (char_length(id_document_path) <= 300),
  experience_summary text not null check (char_length(experience_summary) between 20 and 2000),
  portfolio_url text check (portfolio_url is null or (char_length(portfolio_url) <= 500 and portfolio_url ~* '^https://')),
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.freelancer_applications enable row level security;
revoke all on public.freelancer_applications from public, anon, authenticated;
grant select on public.freelancer_applications to authenticated;
grant insert (user_id, phone, county, id_document_path, experience_summary, portfolio_url) on public.freelancer_applications to authenticated;
grant update (phone, county, id_document_path, experience_summary, portfolio_url) on public.freelancer_applications to authenticated;
create policy "Applicant and admins read applications" on public.freelancer_applications for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "Freelancers apply" on public.freelancer_applications for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.account_type()) = 'freelancer' and (select private.is_active()));
create policy "Applicants edit until verified" on public.freelancer_applications for update to authenticated
  using (user_id = (select auth.uid()) and coalesce((select private.verification_status()), 'pending') <> 'verified')
  with check (user_id = (select auth.uid()));
create trigger applications_touch before update on public.freelancer_applications for each row execute function private.touch_updated_at();
create function private.resubmit_application() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  update public.account_status set verification_status = 'pending', review_note = null where user_id = new.user_id and verification_status = 'rejected';
  return new;
end $$;
revoke all on function private.resubmit_application() from public, anon;
create trigger applications_resubmit after insert or update on public.freelancer_applications for each row execute function private.resubmit_application();

create table public.quote_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  email text not null check (char_length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text check (phone is null or phone ~ '^\+?[0-9 ]{9,18}$'),
  company text check (company is null or char_length(company) <= 120),
  service text not null check (service in ('website','web-app','mobile-app','ecommerce','ui-ux','branding','ai','marketing-seo','cloud-devops','security','it-support','other')),
  budget_range text check (budget_range is null or budget_range in ('under-50k','50k-150k','150k-500k','500k-1500k','over-1500k','not-sure')),
  timeline text check (timeline is null or timeline in ('asap','1-month','1-3-months','flexible')),
  details text not null check (char_length(details) between 20 and 4000),
  status text not null default 'new' check (status in ('new','contacted','quoted','won','lost')),
  admin_notes text check (admin_notes is null or char_length(admin_notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index quote_requests_created_idx on public.quote_requests (created_at desc);
create index quote_requests_user_idx on public.quote_requests (user_id);
alter table public.quote_requests enable row level security;
revoke all on public.quote_requests from public, anon, authenticated;
grant insert (name, email, phone, company, service, budget_range, timeline, details) on public.quote_requests to anon, authenticated;
grant select on public.quote_requests to authenticated;
grant update (status, admin_notes) on public.quote_requests to authenticated;
create policy "Anyone can request a quote" on public.quote_requests for insert to anon, authenticated with check (status = 'new');
create policy "Owner and admins read quotes" on public.quote_requests for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "Admins manage quotes" on public.quote_requests for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create function private.throttle_quote_requests() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if (select count(*) from public.quote_requests where lower(email) = lower(new.email) and created_at > now() - interval '1 hour') >= 3 then
    raise exception 'Too many requests for this email. Please try again later.';
  end if;
  if (select count(*) from public.quote_requests where created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Venus is receiving a lot of requests. Please try again shortly.';
  end if;
  return new;
end $$;
revoke all on function private.throttle_quote_requests() from public, anon;
create trigger quote_requests_throttle before insert on public.quote_requests for each row execute function private.throttle_quote_requests();
create trigger quote_requests_touch before update on public.quote_requests for each row execute function private.touch_updated_at();
create trigger quote_requests_audit after update on public.quote_requests for each row execute function private.log_change();

-- Private bucket for ID documents: owner folder only, admins can read.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('verification-docs', 'verification-docs', false, 5242880, array['image/jpeg','image/png','application/pdf'])
on conflict (id) do nothing;
create policy "Owners upload verification docs" on storage.objects for insert to authenticated
  with check (bucket_id = 'verification-docs' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Owners and admins read verification docs" on storage.objects for select to authenticated
  using (bucket_id = 'verification-docs' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin())));
create policy "Owners replace verification docs" on storage.objects for update to authenticated
  using (bucket_id = 'verification-docs' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'verification-docs' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Owners delete verification docs" on storage.objects for delete to authenticated
  using (bucket_id = 'verification-docs' and (storage.foldername(name))[1] = (select auth.uid())::text);

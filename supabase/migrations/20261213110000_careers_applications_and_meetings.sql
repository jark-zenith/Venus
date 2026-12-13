-- Account-bound Venus Careers applications and founder meeting requests.
create table if not exists public.career_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  applicant_email text not null check (char_length(applicant_email) <= 320),
  application_type text not null check (application_type in ('management', 'freelancer')),
  role_slug text not null check (role_slug in (
    'operations-administration-manager',
    'business-development-partnerships-manager',
    'project-delivery-manager',
    'marketing-communications-manager',
    'people-talent-manager',
    'web-developer',
    'graphic-brand-designer',
    'video-editor-content-creator',
    'ai-automation-specialist',
    'digital-marketing-specialist',
    'ui-ux-designer',
    'mobile-app-developer',
    'content-writer',
    'it-technical-support'
  )),
  role_title text not null check (char_length(btrim(role_title)) between 3 and 120),
  experience_summary text not null check (char_length(btrim(experience_summary)) between 30 and 4000),
  portfolio_url text check (portfolio_url is null or (char_length(portfolio_url) <= 500 and portfolio_url ~* '^https://')),
  expected_compensation text check (expected_compensation is null or char_length(expected_compensation) <= 500),
  preferred_meeting_at timestamptz not null,
  preferred_meeting_timezone text not null check (char_length(preferred_meeting_timezone) between 3 and 64),
  meeting_status text not null default 'requested' check (meeting_status in ('requested','confirmed','rescheduled','completed','cancelled')),
  confirmed_meeting_at timestamptz,
  meeting_link text check (meeting_link is null or (char_length(meeting_link) <= 1000 and meeting_link ~* '^https://')),
  application_status text not null default 'pending' check (application_status in ('pending','under_review','shortlisted','accepted','rejected')),
  applicant_note text check (applicant_note is null or char_length(applicant_note) <= 1500),
  founder_note text check (founder_note is null or char_length(founder_note) <= 2000),
  reviewed_by uuid references auth.users(id),
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint career_application_role_track_matches check (
    (application_type = 'management' and role_slug in (
      'operations-administration-manager',
      'business-development-partnerships-manager',
      'project-delivery-manager',
      'marketing-communications-manager',
      'people-talent-manager'
    ))
    or
    (application_type = 'freelancer' and role_slug in (
      'web-developer',
      'graphic-brand-designer',
      'video-editor-content-creator',
      'ai-automation-specialist',
      'digital-marketing-specialist',
      'ui-ux-designer',
      'mobile-app-developer',
      'content-writer',
      'it-technical-support'
    ))
  ),
  constraint career_confirmed_meeting_has_details check (
    meeting_status not in ('confirmed','completed')
    or (confirmed_meeting_at is not null and meeting_link is not null)
  )
);

create or replace function private.set_career_application_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  select u.email into new.applicant_email from auth.users as u where u.id = new.user_id;
  if new.applicant_email is null then
    raise exception 'A valid Venus account email is required';
  end if;
  return new;
end;
$function$;

drop trigger if exists career_applications_set_email on public.career_applications;
create trigger career_applications_set_email
  before insert on public.career_applications
  for each row execute function private.set_career_application_email();

create index if not exists career_applications_user_submitted_idx
  on public.career_applications (user_id, submitted_at desc);
create index if not exists career_applications_review_queue_idx
  on public.career_applications (application_status, meeting_status, submitted_at desc);

alter table public.career_applications enable row level security;
revoke all on public.career_applications from public, anon, authenticated;
grant select on public.career_applications to authenticated;
grant insert (
  user_id, application_type, role_slug, role_title, experience_summary,
  portfolio_url, expected_compensation, preferred_meeting_at,
  preferred_meeting_timezone, applicant_note
) on public.career_applications to authenticated;
grant update (
  preferred_meeting_at, preferred_meeting_timezone, applicant_note,
  application_status, meeting_status, confirmed_meeting_at, meeting_link,
  founder_note, reviewed_by
) on public.career_applications to authenticated;

drop policy if exists "Applicants read own career applications" on public.career_applications;
create policy "Applicants read own career applications"
  on public.career_applications for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Admins read career applications" on public.career_applications;
create policy "Admins read career applications"
  on public.career_applications for select to authenticated
  using ((select private.is_admin()));

drop policy if exists "Applicants submit career applications" on public.career_applications;
create policy "Applicants submit career applications"
  on public.career_applications for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and application_status = 'pending'
    and meeting_status = 'requested'
    and confirmed_meeting_at is null
    and meeting_link is null
    and founder_note is null
    and reviewed_by is null
  );

drop policy if exists "Applicants update their requested meeting" on public.career_applications;
create policy "Applicants update their requested meeting"
  on public.career_applications for update to authenticated
  using (
    user_id = (select auth.uid())
    and meeting_status in ('requested','rescheduled')
    and application_status not in ('accepted','rejected')
  )
  with check (
    user_id = (select auth.uid())
    and meeting_status in ('requested','rescheduled')
    and application_status not in ('accepted','rejected')
  );

drop policy if exists "Admins review career applications" on public.career_applications;
create policy "Admins review career applications"
  on public.career_applications for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create or replace function private.guard_career_application_update()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if not (select private.is_admin()) then
    if (to_jsonb(new) - array['preferred_meeting_at','preferred_meeting_timezone','applicant_note','updated_at'])
       is distinct from
       (to_jsonb(old) - array['preferred_meeting_at','preferred_meeting_timezone','applicant_note','updated_at']) then
      raise exception 'Applicants may only update their requested meeting time and note';
    end if;
    if old.meeting_status not in ('requested','rescheduled')
       or old.application_status in ('accepted','rejected') then
      raise exception 'This meeting request can no longer be changed';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists career_applications_guard_update on public.career_applications;
create trigger career_applications_guard_update
  before update on public.career_applications
  for each row execute function private.guard_career_application_update();

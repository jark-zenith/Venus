-- Venus owner access, freelancer onboarding and private team directory.
-- Applied only after the release checks pass and the owner authorizes deployment.

-- Owners are identified only by public.admin_users. Owner login remains first-factor
-- (email/password, Google or passkey); non-owner staff still require AAL2.
create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path = ''
as $function$
  select (select auth.uid()) is not null
    and exists (select 1 from public.admin_users a where a.user_id = (select auth.uid()))
$function$;
revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

create or replace function private.has_permission(p_permission text)
returns boolean language sql stable security definer set search_path = ''
as $function$
  select (select auth.uid()) is not null and (
    exists (select 1 from public.admin_users a where a.user_id = (select auth.uid()))
    or (
      coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
      and exists (select 1 from public.staff_permissions s where s.user_id = (select auth.uid()) and s.permission = p_permission)
      and not coalesce((select st.is_suspended from public.account_status st where st.user_id = (select auth.uid())), false)
    )
  )
$function$;
revoke all on function private.has_permission(text) from public, anon;
grant execute on function private.has_permission(text) to authenticated;

create or replace function public.my_staff_access()
returns jsonb language sql stable security definer set search_path = ''
as $function$
  select jsonb_build_object(
    'is_owner', exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())),
    'permissions', coalesce((
      select jsonb_agg(s.permission order by s.permission)
      from public.staff_permissions s
      where s.user_id = (select auth.uid())
        and coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
        and not coalesce((select st.is_suspended from public.account_status st where st.user_id = (select auth.uid())), false)
    ), '[]'::jsonb),
    'requires_mfa',
      not exists (select 1 from public.admin_users a where a.user_id = (select auth.uid()))
      and coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2'
      and exists (select 1 from public.staff_permissions s where s.user_id = (select auth.uid()))
      and not coalesce((select st.is_suspended from public.account_status st where st.user_id = (select auth.uid())), false)
  )
  where (select auth.uid()) is not null
$function$;
revoke all on function public.my_staff_access() from public, anon;
grant execute on function public.my_staff_access() to authenticated;

comment on function private.is_admin() is 'True only for the explicitly mapped Venus owner. Owner sign-in supports password, Google or passkey; staff permissions remain separately gated by AAL2.';
comment on function private.has_permission(text) is 'Owners have full access. Non-owner staff require AAL2, an explicit permission grant and an active account.';
comment on function public.my_staff_access() is 'Returns the caller owner flag, AAL2-qualified staff permissions and whether the caller must complete MFA; it never exposes another account.';

-- Permit the owner to assign freelancer role only to an approved team applicant.
create or replace function private.guard_venus_google_account_type()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if old.account_type is not distinct from new.account_type then return new; end if;
  if old.account_type is not null then raise exception 'A Venus account type cannot be changed after it is set'; end if;
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  if auth.uid() <> old.id then
    if private.is_admin() and new.account_type = 'freelancer'
      and exists (select 1 from public.venus_team_applications a where a.user_id = old.id and a.status = 'approved') then
      return new;
    end if;
    raise exception 'Only a Venus owner can assign an approved team applicant';
  end if;
  if new.account_type not in ('client', 'freelancer') then raise exception 'Choose a valid Venus account type'; end if;
  if (select u.raw_app_meta_data ->> 'provider' from auth.users u where u.id = old.id) is distinct from 'google' then
    raise exception 'Only Google signups can complete their account type this way';
  end if;
  return new;
end;
$function$;
revoke all on function private.guard_venus_google_account_type() from public, anon, authenticated;

-- Classify human applicants separately from service/automation accounts.
alter table public.venus_team_applications
  add column if not exists applicant_kind text not null default 'human'
  check (applicant_kind in ('human','ai_agent'));
update public.venus_team_applications a
   set applicant_kind='ai_agent'
  from auth.users u
 where u.id=a.user_id
   and lower(u.email)='ivyassistantai@gmail.com';

-- Owner-only private team directory. No direct grants or public RLS policy.
create table if not exists public.venus_team_directory (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role_title text not null default 'Freelancer' check (char_length(btrim(role_title)) between 1 and 80),
  engagement_type text not null default 'freelancer' check (engagement_type in ('freelancer','employee','contractor','advisor')),
  headline text check (headline is null or char_length(headline) <= 120),
  bio text check (bio is null or char_length(bio) <= 3000),
  location text check (location is null or char_length(location) <= 120),
  skills text[] not null default '{}',
  portfolio_url text check (portfolio_url is null or (char_length(portfolio_url) <= 500 and portfolio_url ~* '^https://')),
  profile_image_url text check (profile_image_url is null or (char_length(profile_image_url) <= 1000 and profile_image_url ~* '^https://')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint venus_team_skills_limit check (cardinality(skills) <= 30)
);
create index if not exists venus_team_directory_active_idx on public.venus_team_directory (is_active, updated_at desc);
alter table public.venus_team_directory enable row level security;
revoke all on public.venus_team_directory from public, anon, authenticated;

create or replace function private.touch_venus_team_directory_updated_at()
returns trigger language plpgsql set search_path = ''
as $function$ begin new.updated_at := now(); return new; end; $function$;
revoke all on function private.touch_venus_team_directory_updated_at() from public, anon, authenticated;
drop trigger if exists venus_team_directory_touch on public.venus_team_directory;
create trigger venus_team_directory_touch before update on public.venus_team_directory
for each row execute function private.touch_venus_team_directory_updated_at();

create or replace function public.admin_list_venus_team()
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
begin
  if not private.is_admin() then raise exception 'Only Venus owners can view the team directory.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'applications', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id',a.user_id,'first_name',a.first_name,'last_name',a.last_name,'email',a.email,'status',a.status,'applicant_kind',a.applicant_kind,
        'submitted_at',a.submitted_at,'reviewed_at',a.reviewed_at,'email_confirmed',u.email_confirmed_at is not null,
        'account_type',p.account_type,'verification_status',st.verification_status,'is_suspended',coalesce(st.is_suspended,false),
        'has_freelancer_profile',fp.user_id is not null,'has_freelancer_application',fa.user_id is not null,
        'agreement_accepted',exists(select 1 from public.consents c where c.user_id=a.user_id and c.doc='freelancer_agreement' and c.version='2026-12-06')
      ) order by a.submitted_at desc)
      from public.venus_team_applications a join auth.users u on u.id=a.user_id
      left join public.profiles p on p.id=a.user_id left join public.account_status st on st.user_id=a.user_id
      left join public.freelancer_profiles fp on fp.user_id=a.user_id left join public.freelancer_applications fa on fa.user_id=a.user_id
    ),'[]'::jsonb),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id',d.user_id,'email',u.email,'first_name',p.first_name,'last_name',p.last_name,'account_type',p.account_type,
        'role_title',d.role_title,'engagement_type',d.engagement_type,'headline',d.headline,'bio',d.bio,'location',d.location,
        'skills',d.skills,'portfolio_url',d.portfolio_url,'profile_image_url',d.profile_image_url,'is_active',d.is_active,
        'verification_status',st.verification_status,'is_suspended',coalesce(st.is_suspended,false),
        'agreement_accepted',exists(select 1 from public.consents c where c.user_id=d.user_id and c.doc='freelancer_agreement' and c.version='2026-12-06'),
        'application_status',a.status,'updated_at',d.updated_at
      ) order by d.is_active desc,d.updated_at desc)
      from public.venus_team_directory d join auth.users u on u.id=d.user_id
      left join public.profiles p on p.id=d.user_id left join public.account_status st on st.user_id=d.user_id
      left join public.venus_team_applications a on a.user_id=d.user_id
    ),'[]'::jsonb)
  );
end;
$function$;
revoke all on function public.admin_list_venus_team() from public, anon;
grant execute on function public.admin_list_venus_team() to authenticated;

create or replace function public.admin_review_venus_team_application(p_user_id uuid,p_status text,p_note text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_actor uuid := (select auth.uid()); v_application public.venus_team_applications%rowtype;
begin
  if not private.is_admin() then raise exception 'Only Venus owners can review team applications.' using errcode='42501'; end if;
  if p_status is null or p_status not in ('approved','rejected') then raise exception 'Choose approved or rejected.' using errcode='22023'; end if;
  if p_note is not null and char_length(p_note)>500 then raise exception 'Keep the review note under 500 characters.' using errcode='22023'; end if;
  select * into v_application from public.venus_team_applications where user_id=p_user_id for update;
  if not found then raise exception 'Venus team application not found.' using errcode='P0002'; end if;
  update public.venus_team_applications set status=p_status,review_note=nullif(btrim(coalesce(p_note,'')),''),reviewed_at=now(),reviewed_by=v_actor where user_id=p_user_id;
  insert into public.audit_log(actor_id,action,entity,entity_id,meta)
  values(v_actor,'REVIEW_TEAM_APPLICATION','venus_team_applications',p_user_id::text,jsonb_build_object('from',v_application.status,'to',p_status,'note',p_note));
  return jsonb_build_object('user_id',p_user_id,'status',p_status);
end;
$function$;
revoke all on function public.admin_review_venus_team_application(uuid,text,text) from public, anon;
grant execute on function public.admin_review_venus_team_application(uuid,text,text) to authenticated;

create or replace function public.admin_activate_venus_freelancer(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_actor uuid := (select auth.uid()); v_email text; v_confirmed boolean; v_account_type text; v_suspended boolean; v_applicant_kind text;
begin
  if not private.is_admin() then raise exception 'Only Venus owners can activate freelancers.' using errcode='42501'; end if;
  select u.email,(u.email_confirmed_at is not null),p.account_type,coalesce(st.is_suspended,false)
    into v_email,v_confirmed,v_account_type,v_suspended
    from auth.users u join public.profiles p on p.id=u.id left join public.account_status st on st.user_id=u.id
   where u.id=p_user_id;
  if not found then raise exception 'Venus account not found.' using errcode='P0002'; end if;
  if not v_confirmed then raise exception 'The applicant must confirm their email before freelancer activation.' using errcode='22023'; end if;
  if v_suspended then raise exception 'A suspended Venus account cannot be activated as a freelancer.' using errcode='42501'; end if;
  if v_account_type is not null and v_account_type <> 'freelancer' then raise exception 'This account already has a different Venus account type and cannot be converted.' using errcode='22023'; end if;
  select a.applicant_kind into v_applicant_kind from public.venus_team_applications a
   where a.user_id=p_user_id and a.status='approved';
  if not found then
    raise exception 'Approve the Venus team application before activating this freelancer.' using errcode='22023';
  end if;
  if v_applicant_kind <> 'human' then
    raise exception 'Service and automation accounts cannot be activated as human freelancers.' using errcode='22023';
  end if;
  update public.profiles set account_type='freelancer',updated_at=now() where id=p_user_id and account_type is null;
  insert into public.freelancer_profiles(user_id) values(p_user_id) on conflict(user_id) do nothing;
  insert into public.account_status(user_id) values(p_user_id) on conflict(user_id) do nothing;
  insert into public.venus_team_directory(user_id,role_title,engagement_type) values(p_user_id,'Freelancer','freelancer') on conflict(user_id) do nothing;
  insert into public.audit_log(actor_id,action,entity,entity_id,meta)
  values(v_actor,'ACTIVATE_FREELANCER','profiles',p_user_id::text,jsonb_build_object('email',v_email,'account_type','freelancer','verification_status','pending'));
  return jsonb_build_object('user_id',p_user_id,'email',v_email,'account_type','freelancer',
    'verification_status',(select s.verification_status from public.account_status s where s.user_id=p_user_id),'agreement_required',true);
end;
$function$;
revoke all on function public.admin_activate_venus_freelancer(uuid) from public, anon;
grant execute on function public.admin_activate_venus_freelancer(uuid) to authenticated;

create or replace function public.admin_save_venus_team_member(
  p_email text,p_role_title text,p_engagement_type text,p_headline text default null,p_bio text default null,
  p_location text default null,p_skills text[] default '{}',p_portfolio_url text default null,
  p_profile_image_url text default null,p_is_active boolean default true
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_actor uuid := (select auth.uid()); v_user_id uuid; v_account_type text; v_suspended boolean;
begin
  if not private.is_admin() then raise exception 'Only Venus owners can manage the team directory.' using errcode='42501'; end if;
  if p_role_title is null or char_length(btrim(p_role_title)) not between 1 and 80 then raise exception 'Enter a role title of 1 to 80 characters.' using errcode='22023'; end if;
  if p_engagement_type is null or p_engagement_type not in ('freelancer','employee','contractor','advisor') then raise exception 'Choose a valid team engagement type.' using errcode='22023'; end if;
  if coalesce(cardinality(p_skills),0)>30 or exists(select 1 from unnest(coalesce(p_skills,'{}'::text[])) as item(skill) where item.skill is null or char_length(btrim(item.skill)) not between 1 and 60) then
    raise exception 'Add up to 30 skills, each between 1 and 60 characters.' using errcode='22023'; end if;
  if p_headline is not null and char_length(p_headline)>120 then raise exception 'Headline is too long.' using errcode='22023'; end if;
  if p_bio is not null and char_length(p_bio)>3000 then raise exception 'Biography is too long.' using errcode='22023'; end if;
  if p_location is not null and char_length(p_location)>120 then raise exception 'Location is too long.' using errcode='22023'; end if;
  if p_portfolio_url is not null and (char_length(p_portfolio_url)>500 or p_portfolio_url !~* '^https://') then raise exception 'Portfolio links must use HTTPS.' using errcode='22023'; end if;
  if p_profile_image_url is not null and (char_length(p_profile_image_url)>1000 or p_profile_image_url !~* '^https://') then raise exception 'Profile image links must use HTTPS.' using errcode='22023'; end if;
  select u.id,p.account_type,coalesce(st.is_suspended,false) into v_user_id,v_account_type,v_suspended
    from auth.users u join public.profiles p on p.id=u.id left join public.account_status st on st.user_id=u.id
   where lower(u.email)=lower(btrim(coalesce(p_email,''))) and u.email_confirmed_at is not null limit 1;
  if v_user_id is null then raise exception 'No email-confirmed Venus account uses that email address.' using errcode='P0002'; end if;
  if v_suspended and coalesce(p_is_active,true) then raise exception 'A suspended Venus account cannot be added to the active team directory.' using errcode='42501'; end if;
  if p_engagement_type='freelancer' and v_account_type is distinct from 'freelancer' then raise exception 'Activate the approved freelancer account before adding it to the directory.' using errcode='22023'; end if;
  insert into public.venus_team_directory(user_id,role_title,engagement_type,headline,bio,location,skills,portfolio_url,profile_image_url,is_active)
  values(v_user_id,btrim(p_role_title),p_engagement_type,nullif(btrim(coalesce(p_headline,'')),''),nullif(btrim(coalesce(p_bio,'')),''),
    nullif(btrim(coalesce(p_location,'')),''),coalesce(p_skills,'{}'::text[]),nullif(btrim(coalesce(p_portfolio_url,'')),''),
    nullif(btrim(coalesce(p_profile_image_url,'')),''),coalesce(p_is_active,true))
  on conflict(user_id) do update set role_title=excluded.role_title,engagement_type=excluded.engagement_type,headline=excluded.headline,
    bio=excluded.bio,location=excluded.location,skills=excluded.skills,portfolio_url=excluded.portfolio_url,
    profile_image_url=excluded.profile_image_url,is_active=excluded.is_active;
  insert into public.audit_log(actor_id,action,entity,entity_id,meta)
  values(v_actor,'SAVE_TEAM_DIRECTORY_MEMBER','venus_team_directory',v_user_id::text,jsonb_build_object('role_title',p_role_title,'engagement_type',p_engagement_type,'is_active',p_is_active));
  return jsonb_build_object('user_id',v_user_id,'email',p_email,'role_title',p_role_title);
end;
$function$;
revoke all on function public.admin_save_venus_team_member(text,text,text,text,text,text,text[],text,text,boolean) from public, anon;
grant execute on function public.admin_save_venus_team_member(text,text,text,text,text,text,text[],text,text,boolean) to authenticated;

-- Verification requires acceptance of the current Freelancer Agreement version.
create or replace function private.is_verified_freelancer()
returns boolean language sql stable security definer set search_path = ''
as $function$
  select exists(select 1 from public.profiles p join public.account_status s on s.user_id=p.id
    where p.id=(select auth.uid()) and p.account_type='freelancer' and s.verification_status='verified' and not s.is_suspended)
    and exists(select 1 from public.consents c where c.user_id=(select auth.uid()) and c.doc='freelancer_agreement' and c.version='2026-12-06')
$function$;
revoke all on function private.is_verified_freelancer() from public, anon;
grant execute on function private.is_verified_freelancer() to authenticated;
comment on table public.venus_team_directory is 'Private Venus owner-managed team directory. Read/write only through owner-authorized admin RPCs; never expose to public AI agents.';


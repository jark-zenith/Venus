-- Add a PostgREST-visible profile relationship for founder review queries.
-- The existing auth.users foreign key remains in place as an additional identity constraint.
alter table public.career_applications
  add constraint career_applications_profile_id_fkey
  foreign key (user_id) references public.profiles(id) on delete cascade;

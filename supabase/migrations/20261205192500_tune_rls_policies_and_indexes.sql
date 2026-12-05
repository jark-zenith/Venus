-- Performance: index the contracts.job_id foreign key and merge overlapping permissive policies (same rules, fewer evaluations).
create index if not exists contracts_job_idx on public.contracts (job_id);

alter policy "Anyone can view open jobs" on public.jobs to anon;
drop policy "Clients see own jobs" on public.jobs;
drop policy "Admins read jobs" on public.jobs;
create policy "Signed-in users read jobs" on public.jobs for select to authenticated
  using (status = 'open' or client_id = (select auth.uid()) or (select private.is_admin()));

drop policy "Clients edit own jobs" on public.jobs;
drop policy "Admins edit jobs" on public.jobs;
create policy "Owners and admins edit jobs" on public.jobs for update to authenticated
  using ((client_id = (select auth.uid()) and (select private.is_active())) or (select private.is_admin()))
  with check (client_id = (select auth.uid()) or (select private.is_admin()));

drop policy "Admins read all profiles" on public.profiles;
drop policy "Users can read their own profile" on public.profiles;
create policy "Users and admins read profiles" on public.profiles for select to authenticated
  using ((select auth.uid()) = id or (select private.is_admin()));

drop policy "Freelancers withdraw proposals" on public.proposals;
drop policy "Clients shortlist or reject" on public.proposals;
create policy "Freelancers withdraw, clients shortlist or reject" on public.proposals for update to authenticated
  using (
    (freelancer_id = (select auth.uid()) and status in ('pending','shortlisted'))
    or (status in ('pending','shortlisted') and exists (select 1 from public.jobs j where j.id = job_id and j.client_id = (select auth.uid())))
  )
  with check (
    (freelancer_id = (select auth.uid()) and status = 'withdrawn')
    or (status in ('shortlisted','rejected') and exists (select 1 from public.jobs j where j.id = job_id and j.client_id = (select auth.uid())))
  );

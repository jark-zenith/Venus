-- Require Supabase Auth AAL2 for every database authorization path
-- that grants Venus owner or staff administrative access.
--
-- my_staff_access() intentionally remains available to the signed-in user
-- so the admin gate can identify staff and prompt for MFA. It returns only
-- that caller's own role/permission summary.

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    and exists (
      select 1 from public.admin_users
      where user_id = (select auth.uid())
    )
$function$;

create or replace function private.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select (select auth.uid()) is not null
    and coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    and (
      exists (
        select 1 from public.admin_users a
        where a.user_id = (select auth.uid())
      )
      or (
        exists (
          select 1 from public.staff_permissions s
          where s.user_id = (select auth.uid()) and s.permission = p_permission
        )
        and not coalesce((
          select st.is_suspended from public.account_status st
          where st.user_id = (select auth.uid())
        ), false)
      )
    )
$function$;

comment on function private.is_admin() is
  'Returns true only for a Venus owner with Supabase Auth AAL2 (verified MFA).';

comment on function private.has_permission(text) is
  'Returns true only for a Venus owner or active staff member with AAL2 and the requested permission.';

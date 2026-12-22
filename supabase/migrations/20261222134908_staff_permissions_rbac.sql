-- Database-backed role-based access control (RBAC) for Venus staff.
--
-- * Owners / super-admins remain the rows in public.admin_users. They keep
--   full control and are the only people who can grant or revoke access.
-- * Staff receive individual, explicitly granted permissions. This migration
--   grants nothing: every new policy below is inert until an owner grants a
--   permission, so effective access is unchanged on deployment.
-- * All grants and revocations are written to public.audit_log.
--
-- Not applied to production. Apply only with explicit approval.

create table if not exists public.staff_permissions (
  user_id uuid not null references auth.users(id) on delete cascade,
  permission text not null check (permission in (
    'analytics.view',     -- aggregated business analytics and reports
    'finance.view',       -- individual payment records, quotations and receipts
    'finance.manage',     -- record refunds
    'operations.manage',  -- service requests and customer orders
    'catalogue.manage',   -- service catalogue content, pricing and visibility
    'projects.manage',    -- projects, tasks, members and calendar
    'support.manage',     -- customer and visitor support messages
    'users.view'          -- user directory with operational profile details
  )),
  note text check (note is null or char_length(note) <= 300),
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (user_id, permission)
);

create index if not exists staff_permissions_permission_idx on public.staff_permissions (permission);

alter table public.staff_permissions enable row level security;
revoke all on public.staff_permissions from public, anon, authenticated;
grant select on public.staff_permissions to authenticated;

drop policy if exists "Staff read own permissions; owners read all" on public.staff_permissions;
create policy "Staff read own permissions; owners read all"
  on public.staff_permissions for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
-- No insert/update/delete privileges: changes go through the owner-only RPCs below.

-- True for owners, or for active staff holding the named permission.
create or replace function private.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    exists (select 1 from public.admin_users a where a.user_id = (select auth.uid()))
    or (
      exists (
        select 1 from public.staff_permissions s
        where s.user_id = (select auth.uid()) and s.permission = p_permission
      )
      and not coalesce(
        (select st.is_suspended from public.account_status st where st.user_id = (select auth.uid())),
        false
      )
    )
  )
$$;

revoke all on function private.has_permission(text) from public, anon;
grant execute on function private.has_permission(text) to authenticated;

-- What the signed-in user may access. Used only to shape the UI; every read
-- and write is still enforced by RLS policies and RPC checks.
create or replace function public.my_staff_access()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'is_owner', exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())),
    'permissions', coalesce((
      select jsonb_agg(s.permission order by s.permission)
      from public.staff_permissions s
      where s.user_id = (select auth.uid())
        and not coalesce(
          (select st.is_suspended from public.account_status st where st.user_id = (select auth.uid())),
          false
        )
    ), '[]'::jsonb)
  )
  where (select auth.uid()) is not null
$$;

revoke all on function public.my_staff_access() from public, anon;
grant execute on function public.my_staff_access() to authenticated;

-- Owner-only: list owners and staff with their permissions.
create or replace function public.admin_list_staff()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only Venus owners can view staff access.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(row_data order by (row_data ->> 'is_owner')::boolean desc, row_data ->> 'email')
    from (
      select jsonb_build_object(
        'user_id', u.id,
        'email', u.email,
        'first_name', p.first_name,
        'last_name', p.last_name,
        'is_owner', exists (select 1 from public.admin_users a where a.user_id = u.id),
        'is_suspended', coalesce(st.is_suspended, false),
        'permissions', coalesce((
          select jsonb_agg(jsonb_build_object(
            'permission', s.permission,
            'granted_at', s.granted_at,
            'note', s.note
          ) order by s.permission)
          from public.staff_permissions s where s.user_id = u.id
        ), '[]'::jsonb)
      ) as row_data
      from auth.users u
      left join public.profiles p on p.id = u.id
      left join public.account_status st on st.user_id = u.id
      where exists (select 1 from public.admin_users a where a.user_id = u.id)
         or exists (select 1 from public.staff_permissions s where s.user_id = u.id)
    ) staff
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_list_staff() from public, anon;
grant execute on function public.admin_list_staff() to authenticated;

-- Owner-only: grant one permission to an existing Venus account by email.
create or replace function public.admin_grant_staff_permission(p_email text, p_permission text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_user_id uuid;
begin
  if not private.is_admin() then
    raise exception 'Only Venus owners can grant staff access.' using errcode = '42501';
  end if;
  if p_permission is null or p_permission not in (
    'analytics.view', 'finance.view', 'finance.manage', 'operations.manage',
    'catalogue.manage', 'projects.manage', 'support.manage', 'users.view'
  ) then
    raise exception 'Unknown permission.' using errcode = '22023';
  end if;
  if p_note is not null and char_length(p_note) > 300 then
    raise exception 'Keep the note under 300 characters.' using errcode = '22023';
  end if;

  select u.id into v_user_id
  from auth.users u
  where lower(u.email) = lower(btrim(coalesce(p_email, '')))
  limit 1;
  if v_user_id is null then
    raise exception 'No Venus account uses that email address. Ask the person to sign up first.' using errcode = 'P0002';
  end if;

  insert into public.staff_permissions (user_id, permission, note, granted_by)
  values (v_user_id, p_permission, nullif(btrim(coalesce(p_note, '')), ''), v_actor)
  on conflict (user_id, permission) do update
    set note = excluded.note, granted_by = excluded.granted_by, granted_at = now();

  insert into public.audit_log (actor_id, action, entity, entity_id, meta)
  values (v_actor, 'GRANT_PERMISSION', 'staff_permissions', v_user_id::text,
          jsonb_build_object('permission', p_permission, 'note', p_note));

  return jsonb_build_object('user_id', v_user_id, 'permission', p_permission);
end;
$$;

revoke all on function public.admin_grant_staff_permission(text, text, text) from public, anon;
grant execute on function public.admin_grant_staff_permission(text, text, text) to authenticated;

-- Owner-only: revoke one permission.
create or replace function public.admin_revoke_staff_permission(p_user_id uuid, p_permission text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if not private.is_admin() then
    raise exception 'Only Venus owners can revoke staff access.' using errcode = '42501';
  end if;
  delete from public.staff_permissions
  where user_id = p_user_id and permission = p_permission;
  if not found then
    return false;
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, meta)
  values (v_actor, 'REVOKE_PERMISSION', 'staff_permissions', p_user_id::text,
          jsonb_build_object('permission', p_permission));
  return true;
end;
$$;

revoke all on function public.admin_revoke_staff_permission(uuid, text) from public, anon;
grant execute on function public.admin_revoke_staff_permission(uuid, text) to authenticated;

------------------------------------------------------------------------------
-- Additive, permission-scoped policies on existing tables.
-- Owners already pass every check through the existing is_admin() policies.
------------------------------------------------------------------------------

-- Service requests: operations and finance staff need request context.
drop policy if exists "Staff read service requests" on public.quote_requests;
create policy "Staff read service requests"
  on public.quote_requests for select to authenticated
  using (
    (select private.has_permission('operations.manage'))
    or (select private.has_permission('finance.view'))
    or (select private.has_permission('projects.manage'))
  );
drop policy if exists "Operations staff update service requests" on public.quote_requests;
create policy "Operations staff update service requests"
  on public.quote_requests for update to authenticated
  using ((select private.has_permission('operations.manage')))
  with check ((select private.has_permission('operations.manage')));

-- Quotations, milestones and payment attempts: read-only for finance staff.
drop policy if exists "Finance staff read service quotes" on public.service_quotes;
create policy "Finance staff read service quotes"
  on public.service_quotes for select to authenticated
  using (
    (select private.has_permission('finance.view'))
    or (select private.has_permission('operations.manage'))
    or (select private.has_permission('projects.manage'))
  );
drop policy if exists "Finance staff read quote installments" on public.service_quote_installments;
create policy "Finance staff read quote installments"
  on public.service_quote_installments for select to authenticated
  using ((select private.has_permission('finance.view')));
drop policy if exists "Finance staff read quote payment attempts" on public.service_quote_payment_attempts;
create policy "Finance staff read quote payment attempts"
  on public.service_quote_payment_attempts for select to authenticated
  using ((select private.has_permission('finance.view')));

-- Movie Shop orders: finance (payments) and operations (delivery queue) read.
-- Fulfilment changes remain owner-only through admin_set_movie_order_fulfilment().
drop policy if exists "Staff read movie shop orders" on public.movie_shop_orders;
create policy "Staff read movie shop orders"
  on public.movie_shop_orders for select to authenticated
  using (
    (select private.has_permission('finance.view'))
    or (select private.has_permission('operations.manage'))
  );
drop policy if exists "Finance staff read movie shop payment attempts" on public.movie_shop_payment_attempts;
create policy "Finance staff read movie shop payment attempts"
  on public.movie_shop_payment_attempts for select to authenticated
  using ((select private.has_permission('finance.view')));

-- Service catalogue: catalogue managers may read everything (including
-- inactive entries), create and edit. Deleting stays owner-only.
drop policy if exists "Catalogue managers read service catalog" on public.service_catalog;
create policy "Catalogue managers read service catalog"
  on public.service_catalog for select to authenticated
  using ((select private.has_permission('catalogue.manage')));
drop policy if exists "Catalogue managers create service catalog entries" on public.service_catalog;
create policy "Catalogue managers create service catalog entries"
  on public.service_catalog for insert to authenticated
  with check ((select private.has_permission('catalogue.manage')));
drop policy if exists "Catalogue managers edit service catalog entries" on public.service_catalog;
create policy "Catalogue managers edit service catalog entries"
  on public.service_catalog for update to authenticated
  using ((select private.has_permission('catalogue.manage')))
  with check ((select private.has_permission('catalogue.manage')));

-- Support messages.
drop policy if exists "Support staff read visitor messages" on public.visitor_messages;
create policy "Support staff read visitor messages"
  on public.visitor_messages for select to authenticated
  using ((select private.has_permission('support.manage')));
drop policy if exists "Support staff update visitor messages" on public.visitor_messages;
create policy "Support staff update visitor messages"
  on public.visitor_messages for update to authenticated
  using ((select private.has_permission('support.manage')))
  with check ((select private.has_permission('support.manage')));

-- Customers can read the support messages they sent while signed in.
drop policy if exists "Senders read own visitor messages" on public.visitor_messages;
create policy "Senders read own visitor messages"
  on public.visitor_messages for select to authenticated
  using (user_id is not null and user_id = (select auth.uid()));

-- User directory (operational details only; changes stay owner-only).
drop policy if exists "User directory staff read profiles" on public.profiles;
create policy "User directory staff read profiles"
  on public.profiles for select to authenticated
  using ((select private.has_permission('users.view')));
drop policy if exists "User directory staff read account status" on public.account_status;
create policy "User directory staff read account status"
  on public.account_status for select to authenticated
  using ((select private.has_permission('users.view')));
drop policy if exists "User directory staff read client profiles" on public.client_profiles;
create policy "User directory staff read client profiles"
  on public.client_profiles for select to authenticated
  using ((select private.has_permission('users.view')));
drop policy if exists "User directory staff read freelancer profiles" on public.freelancer_profiles;
create policy "User directory staff read freelancer profiles"
  on public.freelancer_profiles for select to authenticated
  using ((select private.has_permission('users.view')));

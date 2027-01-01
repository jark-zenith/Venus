-- Security hardening: owner AAL2, shared Ivy rate limits, public-form throttle
-- integrity, and least-privilege grants.
--
-- PRE-DEPLOY: the mapped Venus owner MUST enroll a verified TOTP factor and
-- complete an AAL2 challenge BEFORE this migration is applied. After it lands,
-- private.is_admin() and the owner branch of private.has_permission() require
-- auth.jwt() aal = aal2. Password, Google and passkey sessions start at AAL1
-- and cannot open admin RPCs until MFA is completed.

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select (select auth.uid()) is not null
    and coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    and exists (
      select 1 from public.admin_users a
      where a.user_id = (select auth.uid())
    )
$function$;
revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

create or replace function private.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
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
revoke all on function private.has_permission(text) from public, anon;
grant execute on function private.has_permission(text) to authenticated;

-- my_staff_access() stays callable at AAL1 so the admin gate can identify the
-- owner or staff member and prompt for MFA. Privileged flags stay false until AAL2.
create or replace function public.my_staff_access()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select jsonb_build_object(
    'is_owner', exists (
      select 1 from public.admin_users a where a.user_id = (select auth.uid())
    ),
    'permissions', coalesce((
      select jsonb_agg(s.permission order by s.permission)
      from public.staff_permissions s
      where s.user_id = (select auth.uid())
        and coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
        and not coalesce((
          select st.is_suspended from public.account_status st
          where st.user_id = (select auth.uid())
        ), false)
    ), '[]'::jsonb),
    'requires_mfa',
      coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2'
      and (
        exists (select 1 from public.admin_users a where a.user_id = (select auth.uid()))
        or (
          exists (select 1 from public.staff_permissions s where s.user_id = (select auth.uid()))
          and not coalesce((
            select st.is_suspended from public.account_status st
            where st.user_id = (select auth.uid())
          ), false)
        )
      )
  )
  where (select auth.uid()) is not null
$function$;
revoke all on function public.my_staff_access() from public, anon;
grant execute on function public.my_staff_access() to authenticated;

comment on function private.is_admin() is
  'Returns true only for a Venus owner with Supabase Auth AAL2 (verified MFA).';
comment on function private.has_permission(text) is
  'Returns true only for a Venus owner or active staff member with AAL2 and the requested permission.';
comment on function public.my_staff_access() is
  'Returns the caller owner flag, AAL2-qualified staff permissions and whether the caller must complete MFA; it never exposes another account.';

-- Shared Edge Function rate-limit store. Counters live in a private table and
-- are updated only through this SECURITY DEFINER function.
create table if not exists private.edge_rate_limits (
  bucket text not null check (bucket in ('ivy-public-assistant')),
  client_key text not null check (char_length(client_key) between 1 and 128),
  window_started_at timestamptz not null,
  hit_count integer not null check (hit_count >= 0),
  primary key (bucket, client_key)
);
revoke all on table private.edge_rate_limits from public, anon, authenticated, service_role;

create or replace function public.consume_edge_rate_limit(
  p_bucket text,
  p_client_key text,
  p_max integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_key text;
  v_now timestamptz := clock_timestamp();
  v_count integer;
begin
  if p_bucket is distinct from 'ivy-public-assistant' then
    return false;
  end if;
  if p_max is null or p_max < 1 or p_max > 120 then
    return false;
  end if;
  if p_window_seconds is null or p_window_seconds < 30 or p_window_seconds > 3600 then
    return false;
  end if;

  v_key := left(regexp_replace(coalesce(p_client_key, ''), '[^A-Za-z0-9:._-]', '', 'g'), 128);
  if v_key = '' then
    v_key := 'unknown';
  end if;

  insert into private.edge_rate_limits (bucket, client_key, window_started_at, hit_count)
  values (p_bucket, v_key, v_now, 1)
  on conflict (bucket, client_key) do update
    set hit_count = case
          when private.edge_rate_limits.window_started_at <= v_now - make_interval(secs => p_window_seconds)
            then 1
          else private.edge_rate_limits.hit_count + 1
        end,
        window_started_at = case
          when private.edge_rate_limits.window_started_at <= v_now - make_interval(secs => p_window_seconds)
            then v_now
          else private.edge_rate_limits.window_started_at
        end
  returning hit_count into v_count;

  delete from private.edge_rate_limits
  where window_started_at < v_now - interval '2 hours';

  return v_count <= p_max;
end;
$function$;
revoke all on function public.consume_edge_rate_limit(text, text, integer, integer) from public;
grant execute on function public.consume_edge_rate_limit(text, text, integer, integer) to anon, authenticated, service_role;

comment on function public.consume_edge_rate_limit(text, text, integer, integer) is
  'Increments a shared Edge Function rate-limit bucket and returns false when the caller is over the allowed maximum.';

-- Public forms: force server timestamps so clients cannot backdate created_at
-- and bypass the existing per-email / global throttles.
create or replace function private.throttle_quote_requests()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if current_user in ('anon', 'authenticated') then
    new.created_at := now();
    new.updated_at := now();
  end if;
  if new.order_id is null and (
    select count(*) from public.quote_requests
    where order_id is null
      and lower(email) = lower(new.email)
      and created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception 'Too many requests for this email. Please try again later.';
  end if;
  if (select count(*) from public.quote_requests where created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Venus is receiving a lot of requests. Please try again shortly.';
  end if;
  return new;
end;
$function$;
revoke all on function private.throttle_quote_requests() from public, anon, authenticated;

create or replace function private.throttle_visitor_messages()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if current_user in ('anon', 'authenticated') then
    new.created_at := now();
    new.updated_at := now();
  end if;
  if (
    select count(*)
    from public.visitor_messages
    where lower(email) = lower(new.email)
      and created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception 'Too many messages for this email. Please try again later.';
  end if;
  if (
    select count(*)
    from public.visitor_messages
    where created_at > now() - interval '1 minute'
  ) >= 30 then
    raise exception 'Venus is receiving many messages. Please try again shortly.';
  end if;
  return new;
end;
$function$;
revoke all on function private.throttle_visitor_messages() from public, anon, authenticated;

create or replace function private.throttle_shop_product_enquiries()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if current_user in ('anon', 'authenticated') then
    new.created_at := now();
    new.updated_at := now();
  end if;
  if (
    select count(*) from public.shop_product_enquiries
    where lower(customer_email) = lower(new.customer_email)
      and created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception 'Too many product enquiries for this email. Please try again later.';
  end if;
  if (
    select count(*) from public.shop_product_enquiries
    where created_at > now() - interval '1 minute'
  ) >= 30 then
    raise exception 'Venus is receiving many product enquiries. Please try again shortly.';
  end if;
  return new;
end;
$function$;
revoke all on function private.throttle_shop_product_enquiries() from public, anon, authenticated;
grant execute on function private.throttle_shop_product_enquiries() to service_role;

-- Restore column-level INSERT so visitors cannot write timestamps, ids or admin fields.
revoke insert on table public.quote_requests from anon, authenticated;
grant insert (name, email, phone, company, service, budget_range, timeline, details)
  on table public.quote_requests to anon, authenticated;

revoke insert on table public.visitor_messages from anon, authenticated;
grant insert (name, email, message, source_path)
  on table public.visitor_messages to anon, authenticated;

revoke insert on table public.shop_product_enquiries from anon, authenticated;
grant insert (product_id, product_title, user_id, customer_name, customer_email, customer_phone, delivery_location, message, status)
  on table public.shop_product_enquiries to anon, authenticated;

revoke all on function public.admin_set_shop_order_fulfilment(uuid, text) from public, anon;
grant execute on function public.admin_set_shop_order_fulfilment(uuid, text) to authenticated;

-- Stage 2 consistency fixes for audit items A-D.
--
-- This migration is written to be safe on both:
--   * a fresh database built from this repository's migration history, and
--   * the live project, which was patched by hand in places (see
--     docs/DATABASE_MIGRATIONS.md, "Known production drift").
-- It has NOT been applied to production. Apply only with explicit approval.

------------------------------------------------------------------------------
-- A. private.log_change(): identity lookup through JSONB.
--
-- The original definition read new.id directly, which raises
-- "record new has no field id" on tables keyed by user_id (account_status).
-- Production already runs a repaired JSONB-based version, so the function is
-- only replaced where the original new.id-based body is still installed.
-- Production's hand-applied fix is therefore left untouched.
------------------------------------------------------------------------------
do $migration$
begin
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.proname = 'log_change'
      and pg_get_functiondef(p.oid) like '%new.id::text%'
  ) then
    execute $definition$
      create or replace function private.log_change()
      returns trigger
      language plpgsql
      security definer
      set search_path = ''
      as $body$
      declare
        v_row jsonb := to_jsonb(new);
      begin
        insert into public.audit_log (actor_id, action, entity, entity_id, meta)
        values (
          (select auth.uid()),
          tg_op,
          tg_table_name,
          coalesce(v_row ->> 'id', v_row ->> 'user_id'),
          jsonb_build_object('new', v_row - 'cover_letter')
        );
        return new;
      end;
      $body$
    $definition$;
    revoke all on function private.log_change() from public, anon;
  end if;
end;
$migration$;

------------------------------------------------------------------------------
-- B. Movie Shop fulfilment through a narrowly scoped administrator RPC.
--
-- authenticated keeps SELECT-only table privileges on movie_shop_orders. The
-- RPC re-checks every fulfilment safeguard on the server (paid, not test
-- mode, distribution rights confirmed, not a test-only listing, valid state
-- transition) and writes an audit record. No table-level UPDATE is granted.
------------------------------------------------------------------------------
create or replace function public.admin_set_movie_order_fulfilment(p_order_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_order public.movie_shop_orders%rowtype;
  v_rights_confirmed boolean;
  v_test_only boolean;
  v_delivered_at timestamptz;
begin
  if v_actor is null then
    raise exception 'Sign in as a Venus administrator to update fulfilment.' using errcode = '42501';
  end if;
  if not private.is_admin() then
    raise exception 'Only Venus administrators can update Movie Shop fulfilment.' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('awaiting_delivery', 'sent') then
    raise exception 'Unsupported fulfilment status.' using errcode = '22023';
  end if;

  select * into v_order from public.movie_shop_orders o where o.id = p_order_id for update;
  if not found then
    raise exception 'Movie Shop order not found.' using errcode = 'P0002';
  end if;

  select p.rights_confirmed, p.is_test_only
    into v_rights_confirmed, v_test_only
    from public.movie_shop_products p
   where p.id = v_order.product_id;

  if v_order.status <> 'paid' then
    raise exception 'Only orders with a verified payment can be fulfilled.' using errcode = '22023';
  end if;
  if v_order.test_mode then
    raise exception 'Test-mode orders can never be fulfilled.' using errcode = '22023';
  end if;
  if not coalesce(v_rights_confirmed, false) or coalesce(v_test_only, true) then
    raise exception 'Fulfilment stays blocked until distribution rights are confirmed for this title.' using errcode = '22023';
  end if;

  if p_status = 'awaiting_delivery' then
    if v_order.fulfillment_status <> 'blocked_pending_rights' then
      raise exception 'This order is already queued, sent or cancelled.' using errcode = '22023';
    end if;
    update public.movie_shop_orders o
       set fulfillment_status = 'awaiting_delivery'
     where o.id = p_order_id;
  else
    if v_order.fulfillment_status <> 'awaiting_delivery' then
      raise exception 'Queue the order for delivery before recording it as sent.' using errcode = '22023';
    end if;
    v_delivered_at := now();
    update public.movie_shop_orders o
       set fulfillment_status = 'sent',
           delivered_at = v_delivered_at
     where o.id = p_order_id;
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, meta)
  values (
    v_actor,
    'FULFILMENT',
    'movie_shop_orders',
    p_order_id::text,
    jsonb_build_object('from', v_order.fulfillment_status, 'to', p_status)
  );

  return jsonb_build_object(
    'id', p_order_id,
    'fulfillment_status', p_status,
    'delivered_at', v_delivered_at
  );
end;
$$;

revoke all on function public.admin_set_movie_order_fulfilment(uuid, text) from public, anon;
grant execute on function public.admin_set_movie_order_fulfilment(uuid, text) to authenticated;

comment on function public.admin_set_movie_order_fulfilment(uuid, text) is
  'Administrator-only Movie Shop fulfilment transition (blocked_pending_rights -> awaiting_delivery -> sent). Re-validates payment, test mode and rights on the server and writes audit_log.';

------------------------------------------------------------------------------
-- C. Account type selection.
--
-- Production already grants UPDATE (account_type) to authenticated, which the
-- existing role chooser in account.js relies on (null -> client). The grant is
-- recorded here so fresh databases match production. A guard trigger stops
-- direct API calls from changing an existing account type or choosing any
-- value other than client. Trusted paths are unaffected: security-definer
-- RPCs such as complete_venus_oauth_profile(), the service role and
-- administrators.
------------------------------------------------------------------------------
grant update (account_type) on public.profiles to authenticated;

create or replace function private.guard_profile_account_type()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.account_type is not distinct from old.account_type then
    return new;
  end if;
  -- current_user is the API role for direct PostgREST writes and the function
  -- owner inside security-definer RPCs. Only direct client writes are limited.
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if private.is_admin() then
    return new;
  end if;
  if old.account_type is null and new.account_type = 'client' then
    return new;
  end if;
  raise exception 'Your Venus account type can only be chosen once.' using errcode = '42501';
end;
$$;

revoke all on function private.guard_profile_account_type() from public, anon;

drop trigger if exists profiles_guard_account_type on public.profiles;
create trigger profiles_guard_account_type
before update of account_type on public.profiles
for each row execute function private.guard_profile_account_type();

------------------------------------------------------------------------------
-- D. Administrator access to operational role-profile details.
--
-- The admin console embeds client_profiles and freelancer_profiles when it
-- lists users. Their RLS previously allowed own rows only, so admins saw
-- empty embeds. These policies add read access for administrators only;
-- nothing becomes readable by anonymous visitors or other customers.
------------------------------------------------------------------------------
drop policy if exists "Admins read client profiles" on public.client_profiles;
create policy "Admins read client profiles"
  on public.client_profiles for select to authenticated
  using ((select private.is_admin()));

drop policy if exists "Admins read freelancer profiles" on public.freelancer_profiles;
create policy "Admins read freelancer profiles"
  on public.freelancer_profiles for select to authenticated
  using ((select private.is_admin()));

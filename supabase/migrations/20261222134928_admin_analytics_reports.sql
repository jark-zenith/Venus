-- Read-only analytics, report and directory RPCs for the admin dashboards.
--
-- * Every function checks a staff permission (owners pass all checks).
-- * Figures come from real tables only. Movie Shop test-mode orders are
--   excluded from revenue. Nothing is estimated or seeded.
-- * Day boundaries use Africa/Nairobi time.
--
-- Not applied to production. Apply only with explicit approval.

create or replace function public.admin_business_metrics(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := coalesce(p_from, now() - interval '30 days');
  v_to timestamptz := coalesce(p_to, now());
  v_prev_from timestamptz;
  v_revenue jsonb;
  v_previous jsonb;
  v_daily jsonb;
  v_requests jsonb;
  v_orders jsonb;
  v_quotations jsonb;
  v_payments jsonb;
  v_outstanding jsonb;
  v_users jsonb;
  v_projects jsonb;
  v_movie jsonb;
begin
  if not private.has_permission('analytics.view') then
    raise exception 'You need analytics access to view business metrics.' using errcode = '42501';
  end if;
  if v_to <= v_from then
    raise exception 'The end of the range must be after the start.' using errcode = '22023';
  end if;
  if v_to - v_from > interval '400 days' then
    raise exception 'Choose a range of up to 400 days.' using errcode = '22023';
  end if;
  v_prev_from := v_from - (v_to - v_from);

  select jsonb_build_object(
    'services_kes', coalesce((select sum(a.amount_kes) from public.service_quote_payment_attempts a
      where a.status = 'paid' and a.paid_at >= v_from and a.paid_at < v_to), 0),
    'movie_kes', coalesce((select sum(o.amount_kes) from public.movie_shop_orders o
      where o.status = 'paid' and not o.test_mode and o.paid_at >= v_from and o.paid_at < v_to), 0),
    'refunds_kes', coalesce((select sum(r.amount_kes) from public.payment_refunds r
      where r.refunded_at >= v_from and r.refunded_at < v_to), 0),
    'paid_count', (select count(*) from public.service_quote_payment_attempts a
      where a.status = 'paid' and a.paid_at >= v_from and a.paid_at < v_to)
      + (select count(*) from public.movie_shop_orders o
      where o.status = 'paid' and not o.test_mode and o.paid_at >= v_from and o.paid_at < v_to)
  ) into v_revenue;

  select jsonb_build_object(
    'services_kes', coalesce((select sum(a.amount_kes) from public.service_quote_payment_attempts a
      where a.status = 'paid' and a.paid_at >= v_prev_from and a.paid_at < v_from), 0),
    'movie_kes', coalesce((select sum(o.amount_kes) from public.movie_shop_orders o
      where o.status = 'paid' and not o.test_mode and o.paid_at >= v_prev_from and o.paid_at < v_from), 0),
    'refunds_kes', coalesce((select sum(r.amount_kes) from public.payment_refunds r
      where r.refunded_at >= v_prev_from and r.refunded_at < v_from), 0),
    'requests', (select count(*) from public.quote_requests q
      where q.created_at >= v_prev_from and q.created_at < v_from),
    'orders', (select count(*) from public.customer_orders o
      where o.created_at >= v_prev_from and o.created_at < v_from),
    'new_users', (select count(*) from public.profiles p
      where p.created_at >= v_prev_from and p.created_at < v_from)
  ) into v_previous;

  with days as (
    select d::date as day
    from generate_series(
      (v_from at time zone 'Africa/Nairobi')::date,
      ((v_to - interval '1 microsecond') at time zone 'Africa/Nairobi')::date,
      interval '1 day'
    ) d
  ),
  service_paid as (
    select (a.paid_at at time zone 'Africa/Nairobi')::date as day, sum(a.amount_kes) as kes
    from public.service_quote_payment_attempts a
    where a.status = 'paid' and a.paid_at >= v_from and a.paid_at < v_to
    group by 1
  ),
  movie_paid as (
    select (o.paid_at at time zone 'Africa/Nairobi')::date as day, sum(o.amount_kes) as kes
    from public.movie_shop_orders o
    where o.status = 'paid' and not o.test_mode and o.paid_at >= v_from and o.paid_at < v_to
    group by 1
  ),
  refunded as (
    select (r.refunded_at at time zone 'Africa/Nairobi')::date as day, sum(r.amount_kes) as kes
    from public.payment_refunds r
    where r.refunded_at >= v_from and r.refunded_at < v_to
    group by 1
  ),
  requested as (
    select (q.created_at at time zone 'Africa/Nairobi')::date as day, count(*) as total
    from public.quote_requests q
    where q.created_at >= v_from and q.created_at < v_to
    group by 1
  ),
  ordered as (
    select (o.created_at at time zone 'Africa/Nairobi')::date as day, count(*) as total
    from public.customer_orders o
    where o.created_at >= v_from and o.created_at < v_to
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', d.day,
    'services_kes', coalesce(sp.kes, 0),
    'movie_kes', coalesce(mp.kes, 0),
    'refunds_kes', coalesce(rf.kes, 0),
    'requests', coalesce(rq.total, 0),
    'orders', coalesce(od.total, 0)
  ) order by d.day), '[]'::jsonb)
  into v_daily
  from days d
  left join service_paid sp on sp.day = d.day
  left join movie_paid mp on mp.day = d.day
  left join refunded rf on rf.day = d.day
  left join requested rq on rq.day = d.day
  left join ordered od on od.day = d.day;

  select jsonb_build_object(
    'total', count(*),
    'from_orders', count(*) filter (where q.order_id is not null),
    'by_status', jsonb_build_object(
      'new', count(*) filter (where q.status = 'new'),
      'contacted', count(*) filter (where q.status = 'contacted'),
      'quoted', count(*) filter (where q.status = 'quoted'),
      'won', count(*) filter (where q.status = 'won'),
      'lost', count(*) filter (where q.status = 'lost')
    ),
    'by_service', coalesce((
      select jsonb_agg(jsonb_build_object('service', s.service, 'title', private.service_label(s.service),
        'count', s.total, 'won', s.won) order by s.total desc, s.service)
      from (
        select q2.service, count(*) as total, count(*) filter (where q2.status = 'won') as won
        from public.quote_requests q2
        where q2.created_at >= v_from and q2.created_at < v_to
        group by q2.service
      ) s
    ), '[]'::jsonb)
  ) into v_requests
  from public.quote_requests q
  where q.created_at >= v_from and q.created_at < v_to;

  select jsonb_build_object(
    'total', count(*),
    'cancelled', count(*) filter (where o.status = 'cancelled'),
    'indicative_kes', coalesce(sum(o.indicative_total_kes) filter (where o.status <> 'cancelled'), 0)
  ) into v_orders
  from public.customer_orders o
  where o.created_at >= v_from and o.created_at < v_to;

  select jsonb_build_object(
    'created', count(*),
    'total_kes', coalesce(sum(sq.total_kes), 0),
    'average_kes', coalesce(round(avg(sq.total_kes)), 0),
    'cancelled', count(*) filter (where sq.status = 'cancelled')
  ) into v_quotations
  from public.service_quotes sq
  where sq.created_at >= v_from and sq.created_at < v_to;

  select jsonb_build_object(
    'pending', count(*) filter (where a.status = 'pending'),
    'paid', count(*) filter (where a.status = 'paid'),
    'failed', count(*) filter (where a.status = 'failed'),
    'abandoned', count(*) filter (where a.status = 'abandoned'),
    'review_required', count(*) filter (where a.status = 'review_required')
  ) into v_payments
  from public.service_quote_payment_attempts a
  where a.created_at >= v_from and a.created_at < v_to;

  select jsonb_build_object(
    'due_kes', coalesce(sum(i.amount_kes) filter (where i.status in ('due', 'link_issued', 'pending', 'failed')), 0),
    'due_count', count(*) filter (where i.status in ('due', 'link_issued', 'pending', 'failed')),
    'review_required', count(*) filter (where i.status = 'review_required'),
    'locked_kes', coalesce(sum(i.amount_kes) filter (where i.status = 'locked'), 0)
  ) into v_outstanding
  from public.service_quote_installments i
  join public.service_quotes sq on sq.id = i.service_quote_id
  where sq.status <> 'cancelled';

  select jsonb_build_object(
    'total', (select count(*) from public.profiles),
    'new_total', count(*),
    'new_clients', count(*) filter (where p.account_type = 'client'),
    'new_freelancers', count(*) filter (where p.account_type = 'freelancer'),
    'new_unassigned', count(*) filter (where p.account_type is null)
  ) into v_users
  from public.profiles p
  where p.created_at >= v_from and p.created_at < v_to;

  select jsonb_build_object(
    'planning', count(*) filter (where pr.status = 'planning'),
    'active', count(*) filter (where pr.status = 'active'),
    'on_hold', count(*) filter (where pr.status = 'on_hold'),
    'completed', count(*) filter (where pr.status = 'completed'),
    'cancelled', count(*) filter (where pr.status = 'cancelled'),
    'overdue_tasks', (select count(*) from public.project_tasks t
      join public.projects p2 on p2.id = t.project_id
      where t.status <> 'done' and t.due_date < (now() at time zone 'Africa/Nairobi')::date
        and p2.status in ('planning', 'active', 'on_hold'))
  ) into v_projects
  from public.projects pr;

  select jsonb_build_object(
    'paid_orders', count(*) filter (where o.status = 'paid' and o.paid_at >= v_from and o.paid_at < v_to),
    'awaiting_delivery', count(*) filter (where o.status = 'paid' and o.fulfillment_status = 'awaiting_delivery'),
    'overdue_deliveries', count(*) filter (where o.status = 'paid'
      and o.fulfillment_status in ('blocked_pending_rights', 'awaiting_delivery') and o.delivery_due_at < now())
  ) into v_movie
  from public.movie_shop_orders o
  where not o.test_mode;

  return jsonb_build_object(
    'range', jsonb_build_object('from', v_from, 'to', v_to, 'previous_from', v_prev_from),
    'revenue', v_revenue,
    'previous', v_previous,
    'daily', v_daily,
    'requests', v_requests,
    'orders', v_orders,
    'quotations', v_quotations,
    'payments', v_payments,
    'outstanding', v_outstanding,
    'users', v_users,
    'projects', v_projects,
    'movie', v_movie,
    'generated_at', now()
  );
end;
$$;

revoke all on function public.admin_business_metrics(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_business_metrics(timestamptz, timestamptz) to authenticated;

-- Flat rows for CSV reports. Each report kind requires its own permission.
create or replace function public.admin_report_rows(p_kind text, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := coalesce(p_from, now() - interval '30 days');
  v_to timestamptz := coalesce(p_to, now());
  v_rows jsonb;
begin
  if v_to <= v_from or v_to - v_from > interval '400 days' then
    raise exception 'Choose a valid range of up to 400 days.' using errcode = '22023';
  end if;

  if p_kind = 'payments' then
    if not private.has_permission('finance.view') then
      raise exception 'You need finance access for payment reports.' using errcode = '42501';
    end if;
    select coalesce(jsonb_agg(r order by r ->> 'created_at'), '[]'::jsonb) into v_rows
    from (
      select jsonb_build_object(
        'created_at', a.created_at, 'paid_at', a.paid_at, 'reference', a.reference,
        'source', 'service_quote', 'customer_email', qr.email,
        'description', private.service_label(qr.service) || ' - ' || i.stage,
        'amount_kes', a.amount_kes, 'status', a.status, 'channel', a.channel,
        'refunded_kes', coalesce((select sum(x.amount_kes) from public.payment_refunds x where x.payment_reference = a.reference), 0)
      ) as r
      from public.service_quote_payment_attempts a
      join public.service_quote_installments i on i.id = a.installment_id
      join public.service_quotes sq on sq.id = i.service_quote_id
      join public.quote_requests qr on qr.id = sq.quote_request_id
      where a.created_at >= v_from and a.created_at < v_to
      union all
      select jsonb_build_object(
        'created_at', o.created_at, 'paid_at', o.paid_at, 'reference', o.payment_reference,
        'source', 'movie_shop', 'customer_email', o.customer_email,
        'description', 'Movie Shop - ' || o.product_title,
        'amount_kes', o.amount_kes, 'status', o.status, 'channel', null,
        'refunded_kes', coalesce((select sum(x.amount_kes) from public.payment_refunds x where x.movie_order_id = o.id), 0)
      )
      from public.movie_shop_orders o
      where not o.test_mode and o.created_at >= v_from and o.created_at < v_to
    ) report_rows;
  elsif p_kind = 'refunds' then
    if not private.has_permission('finance.view') then
      raise exception 'You need finance access for refund reports.' using errcode = '42501';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object(
      'refunded_at', r.refunded_at, 'payment_reference', r.payment_reference, 'source', r.source,
      'amount_kes', r.amount_kes, 'reason', r.reason, 'provider_reference', r.provider_reference
    ) order by r.refunded_at), '[]'::jsonb) into v_rows
    from public.payment_refunds r
    where r.refunded_at >= v_from and r.refunded_at < v_to;
  elsif p_kind = 'requests' then
    if not private.has_permission('operations.manage') then
      raise exception 'You need operations access for service request reports.' using errcode = '42501';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object(
      'created_at', q.created_at, 'order_number', co.order_number, 'name', q.name, 'email', q.email,
      'phone', q.phone, 'company', q.company, 'service', private.service_label(q.service),
      'package', q.package_name, 'indicative_price_kes', q.package_price_kes,
      'billing_period', q.billing_period, 'timeline', q.timeline, 'status', q.status
    ) order by q.created_at), '[]'::jsonb) into v_rows
    from public.quote_requests q
    left join public.customer_orders co on co.id = q.order_id
    where q.created_at >= v_from and q.created_at < v_to;
  elsif p_kind = 'projects' then
    if not private.has_permission('projects.manage') then
      raise exception 'You need project access for project reports.' using errcode = '42501';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object(
      'name', p.name, 'status', p.status, 'start_date', p.start_date, 'due_date', p.due_date,
      'completed_at', p.completed_at, 'created_at', p.created_at,
      'tasks_total', (select count(*) from public.project_tasks t where t.project_id = p.id),
      'tasks_done', (select count(*) from public.project_tasks t where t.project_id = p.id and t.status = 'done'),
      'tasks_overdue', (select count(*) from public.project_tasks t where t.project_id = p.id and t.status <> 'done'
        and t.due_date < (now() at time zone 'Africa/Nairobi')::date)
    ) order by p.created_at), '[]'::jsonb) into v_rows
    from public.projects p
    where p.created_at < v_to and (p.completed_at is null or p.completed_at >= v_from);
  else
    raise exception 'Unknown report.' using errcode = '22023';
  end if;

  return v_rows;
end;
$$;

revoke all on function public.admin_report_rows(text, timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_report_rows(text, timestamptz, timestamptz) to authenticated;

-- User directory with operational details (no documents, no payment data).
create or replace function public.admin_user_directory(p_search text default null, p_limit integer default 200)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 500);
begin
  if not private.has_permission('users.view') then
    raise exception 'You need user directory access.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(person order by created_at desc)
    from (
      select u.created_at, jsonb_build_object(
        'user_id', u.id,
        'email', u.email,
        'first_name', p.first_name,
        'last_name', p.last_name,
        'account_type', p.account_type,
        'verification_status', st.verification_status,
        'is_suspended', coalesce(st.is_suspended, false),
        'is_owner', exists (select 1 from public.admin_users a where a.user_id = u.id),
        'is_staff', exists (select 1 from public.staff_permissions s where s.user_id = u.id),
        'created_at', u.created_at,
        'last_sign_in_at', u.last_sign_in_at,
        'company_name', cp.company_name,
        'headline', fp.headline
      ) as person
      from auth.users u
      left join public.profiles p on p.id = u.id
      left join public.account_status st on st.user_id = u.id
      left join public.client_profiles cp on cp.user_id = u.id
      left join public.freelancer_profiles fp on fp.user_id = u.id
      where v_search is null
         or lower(u.email) like '%' || v_search || '%'
         or lower(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')) like '%' || v_search || '%'
      order by u.created_at desc
      limit v_limit
    ) people
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_user_directory(text, integer) from public, anon;
grant execute on function public.admin_user_directory(text, integer) to authenticated;

-- Owner-only integration activity derived from recorded events (no secrets).
create or replace function public.admin_integration_activity()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only Venus owners can view integration activity.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'paystack', jsonb_build_object(
      'last_service_payment_at', (select max(a.paid_at) from public.service_quote_payment_attempts a where a.status = 'paid'),
      'last_movie_payment_at', (select max(o.paid_at) from public.movie_shop_orders o where o.status = 'paid' and not o.test_mode),
      'last_test_movie_payment_at', (select max(o.paid_at) from public.movie_shop_orders o where o.status = 'paid' and o.test_mode),
      'attempts_30d', (select count(*) from public.service_quote_payment_attempts a where a.created_at > now() - interval '30 days'),
      'paid_30d', (select count(*) from public.service_quote_payment_attempts a where a.status = 'paid' and a.paid_at > now() - interval '30 days'),
      'review_required_open', (select count(*) from public.service_quote_installments i where i.status = 'review_required')
        + (select count(*) from public.movie_shop_orders o where o.status = 'review_required')
    ),
    'mpesa', jsonb_build_object(
      'payments_total', (select count(*) from public.payments p where p.provider = 'mpesa'),
      'last_payment_at', (select max(p.created_at) from public.payments p where p.provider = 'mpesa'),
      'callbacks_total', (select count(*) from public.mpesa_callbacks)
    ),
    'auth', jsonb_build_object(
      'users_total', (select count(*) from auth.users),
      'google_users', (select count(*) from auth.users u where u.raw_app_meta_data ->> 'provider' = 'google'),
      'email_users', (select count(*) from auth.users u where coalesce(u.raw_app_meta_data ->> 'provider', 'email') = 'email')
    ),
    'notifications', jsonb_build_object(
      'customer_notifications_30d', (select count(*) from public.user_notifications n where n.created_at > now() - interval '30 days')
    ),
    'generated_at', now()
  );
end;
$$;

revoke all on function public.admin_integration_activity() from public, anon;
grant execute on function public.admin_integration_activity() to authenticated;

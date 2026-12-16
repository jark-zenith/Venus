-- Cohort funnel for the Business Analytics dashboard.
--
-- Of the service requests created in a range, how many received a quotation,
-- how many of those had a milestone payment verified as paid (set only by the
-- server-side Paystack verification), and how many of those became a project.
-- Each stage is a subset of the one before. Figures come from real rows only.
--
-- Additive and read-only: one new function, no table or policy changes.
-- Not applied to production. Apply only with explicit approval.

create or replace function public.admin_request_funnel(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := coalesce(p_from, now() - interval '30 days');
  v_to timestamptz := coalesce(p_to, now());
  v_result jsonb;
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

  with cohort as (
    select
      exists (
        select 1 from public.service_quotes sq where sq.quote_request_id = q.id
      ) as quoted,
      exists (
        select 1
        from public.service_quotes sq
        join public.service_quote_installments i on i.service_quote_id = sq.id
        where sq.quote_request_id = q.id and i.status = 'paid'
      ) as paid,
      exists (
        select 1 from public.projects p where p.quote_request_id = q.id
      ) as started
    from public.quote_requests q
    where q.created_at >= v_from and q.created_at < v_to
  )
  select jsonb_build_object(
    'range', jsonb_build_object('from', v_from, 'to', v_to),
    'requests', count(*),
    'quoted', count(*) filter (where quoted),
    'paid', count(*) filter (where quoted and paid),
    'started', count(*) filter (where quoted and paid and started)
  )
  into v_result
  from cohort;

  return v_result;
end;
$$;

revoke all on function public.admin_request_funnel(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_request_funnel(timestamptz, timestamptz) to authenticated;

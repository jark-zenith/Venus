-- Project management (projects, members, tasks, progress updates) and the
-- customer-safe read RPCs used by the customer workspace.
--
-- * Projects are created by owners or staff with projects.manage. Nothing is
--   seeded: there are no sample projects or members.
-- * Members (staff or verified freelancers) see the projects they belong to and
--   can change the status of tasks assigned to them through an RPC.
-- * Customers see their own projects, customer-visible tasks and updates.
--
-- Not applied to production. Apply only with explicit approval.

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 3 and 140),
  summary text check (summary is null or char_length(summary) <= 2000),
  status text not null default 'planning'
    check (status in ('planning', 'active', 'on_hold', 'completed', 'cancelled')),
  customer_id uuid references auth.users(id) on delete set null,
  quote_request_id uuid unique references public.quote_requests(id) on delete set null,
  start_date date,
  due_date date,
  completed_at timestamptz,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint projects_dates_check check (due_date is null or start_date is null or due_date >= start_date)
);

create table if not exists public.project_members (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('lead', 'member', 'reviewer')),
  added_by uuid default auth.uid() references auth.users(id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

create table if not exists public.project_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 200),
  description text check (description is null or char_length(description) <= 4000),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'review', 'done', 'blocked')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  assignee_id uuid references auth.users(id) on delete set null,
  due_date date,
  customer_visible boolean not null default false,
  completed_at timestamptz,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_updates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 2 and 2000),
  customer_visible boolean not null default true,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists projects_status_idx on public.projects (status, due_date);
create index if not exists projects_customer_idx on public.projects (customer_id) where customer_id is not null;
create index if not exists project_members_user_idx on public.project_members (user_id);
create index if not exists project_tasks_project_idx on public.project_tasks (project_id, status);
create index if not exists project_tasks_assignee_idx on public.project_tasks (assignee_id) where assignee_id is not null;
create index if not exists project_tasks_due_idx on public.project_tasks (due_date) where due_date is not null;
create index if not exists project_updates_project_idx on public.project_updates (project_id, created_at desc);

-- Membership helpers (security definer to avoid recursive RLS).
create or replace function private.is_project_member(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.project_members m
    where m.project_id = p_project_id and m.user_id = (select auth.uid())
  )
$$;

create or replace function private.is_project_customer(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.projects p
    where p.id = p_project_id and p.customer_id is not null and p.customer_id = (select auth.uid())
  )
$$;

revoke all on function private.is_project_member(uuid), private.is_project_customer(uuid) from public, anon;
grant execute on function private.is_project_member(uuid), private.is_project_customer(uuid) to authenticated;

-- A project's customer is always derived from its linked service request, so
-- staff cannot attach a project to an unrelated account. Internal projects
-- without a request have no customer.
create or replace function private.prepare_project_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.quote_request_id is not null then
    select qr.user_id into new.customer_id
    from public.quote_requests qr where qr.id = new.quote_request_id;
  else
    new.customer_id := null;
  end if;
  if new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    new.completed_at := now();
  elsif new.status <> 'completed' then
    new.completed_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.prepare_project_row() from public, anon, authenticated;

drop trigger if exists projects_prepare on public.projects;
create trigger projects_prepare
before insert or update on public.projects
for each row execute function private.prepare_project_row();

drop trigger if exists projects_touch on public.projects;
create trigger projects_touch
before update on public.projects
for each row execute function private.touch_updated_at();

drop trigger if exists projects_audit on public.projects;
create trigger projects_audit
after insert or update or delete on public.projects
for each row execute function private.audit_row_change();

create or replace function private.prepare_task_row()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status is distinct from 'done') then
    new.completed_at := now();
  elsif new.status <> 'done' then
    new.completed_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.prepare_task_row() from public, anon, authenticated;

drop trigger if exists project_tasks_prepare on public.project_tasks;
create trigger project_tasks_prepare
before insert or update on public.project_tasks
for each row execute function private.prepare_task_row();

drop trigger if exists project_tasks_touch on public.project_tasks;
create trigger project_tasks_touch
before update on public.project_tasks
for each row execute function private.touch_updated_at();

alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.project_tasks enable row level security;
alter table public.project_updates enable row level security;

revoke all on public.projects, public.project_members, public.project_tasks, public.project_updates
  from public, anon, authenticated;
grant select, insert, update, delete on public.projects, public.project_members, public.project_tasks
  to authenticated;
grant select, insert, delete on public.project_updates to authenticated;

-- projects
drop policy if exists "Project managers manage projects" on public.projects;
create policy "Project managers manage projects"
  on public.projects for all to authenticated
  using ((select private.has_permission('projects.manage')))
  with check ((select private.has_permission('projects.manage')));
drop policy if exists "Members and customers read projects" on public.projects;
create policy "Members and customers read projects"
  on public.projects for select to authenticated
  using ((select private.is_project_member(id)) or customer_id = (select auth.uid()));

-- project_members
drop policy if exists "Project managers manage members" on public.project_members;
create policy "Project managers manage members"
  on public.project_members for all to authenticated
  using ((select private.has_permission('projects.manage')))
  with check ((select private.has_permission('projects.manage')));
drop policy if exists "Members read own memberships" on public.project_members;
create policy "Members read own memberships"
  on public.project_members for select to authenticated
  using (user_id = (select auth.uid()));

-- project_tasks
drop policy if exists "Project managers manage tasks" on public.project_tasks;
create policy "Project managers manage tasks"
  on public.project_tasks for all to authenticated
  using ((select private.has_permission('projects.manage')))
  with check ((select private.has_permission('projects.manage')));
drop policy if exists "Members read project tasks" on public.project_tasks;
create policy "Members read project tasks"
  on public.project_tasks for select to authenticated
  using ((select private.is_project_member(project_id)));
drop policy if exists "Customers read visible project tasks" on public.project_tasks;
create policy "Customers read visible project tasks"
  on public.project_tasks for select to authenticated
  using (customer_visible and (select private.is_project_customer(project_id)));

-- project_updates
drop policy if exists "Project managers manage updates" on public.project_updates;
create policy "Project managers manage updates"
  on public.project_updates for all to authenticated
  using ((select private.has_permission('projects.manage')))
  with check ((select private.has_permission('projects.manage')));
drop policy if exists "Members read updates" on public.project_updates;
create policy "Members read updates"
  on public.project_updates for select to authenticated
  using ((select private.is_project_member(project_id)));
drop policy if exists "Members post updates" on public.project_updates;
create policy "Members post updates"
  on public.project_updates for insert to authenticated
  with check ((select private.is_project_member(project_id)) and created_by = (select auth.uid()));
drop policy if exists "Customers read visible updates" on public.project_updates;
create policy "Customers read visible updates"
  on public.project_updates for select to authenticated
  using (customer_visible and (select private.is_project_customer(project_id)));

-- Notifications for customers and assignees.
create or replace function private.notify_project_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.customer_id is not null and new.status is distinct from old.status then
    perform private.notify_user(new.customer_id, 'project', 'Project status updated',
      new.name || ' is now ' || replace(new.status, '_', ' ') || '.', '/workspace/projects', new.id);
  end if;
  return new;
exception when others then
  raise warning 'Venus project notification skipped: %', sqlerrm;
  return new;
end;
$$;

create or replace function private.notify_project_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project public.projects%rowtype;
begin
  select * into v_project from public.projects where id = new.project_id;
  if new.customer_visible and v_project.customer_id is not null then
    perform private.notify_user(v_project.customer_id, 'project', 'New project update',
      v_project.name || ': ' || left(new.body, 400), '/workspace/projects', new.project_id);
  end if;
  return new;
exception when others then
  raise warning 'Venus project update notification skipped: %', sqlerrm;
  return new;
end;
$$;

create or replace function private.notify_task_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assignee_id is not null
     and new.assignee_id is distinct from (select auth.uid())
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    perform private.notify_user(new.assignee_id, 'task', 'Task assigned to you',
      new.title || coalesce(' (due ' || to_char(new.due_date, 'DD Mon YYYY') || ')', ''), '/workspace/tasks', new.id);
  end if;
  return new;
exception when others then
  raise warning 'Venus task notification skipped: %', sqlerrm;
  return new;
end;
$$;

revoke all on function private.notify_project_status(), private.notify_project_update(), private.notify_task_assignment()
  from public, anon, authenticated;

drop trigger if exists projects_notify_status on public.projects;
create trigger projects_notify_status
after update of status on public.projects
for each row execute function private.notify_project_status();

drop trigger if exists project_updates_notify on public.project_updates;
create trigger project_updates_notify
after insert on public.project_updates
for each row execute function private.notify_project_update();

drop trigger if exists project_tasks_notify_assignee on public.project_tasks;
create trigger project_tasks_notify_assignee
after insert or update of assignee_id on public.project_tasks
for each row execute function private.notify_task_assignment();

-- Assignees update the status of their own tasks (no other columns).
create or replace function public.update_my_task_status(p_task_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.project_tasks%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to update tasks.' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('todo', 'in_progress', 'review', 'done', 'blocked') then
    raise exception 'Unsupported task status.' using errcode = '22023';
  end if;
  select * into v_task from public.project_tasks t where t.id = p_task_id for update;
  if not found or v_task.assignee_id is distinct from (select auth.uid())
     or not private.is_project_member(v_task.project_id) then
    raise exception 'Only the assigned project member can update this task.' using errcode = '42501';
  end if;
  update public.project_tasks set status = p_status where id = p_task_id;
  return jsonb_build_object('id', p_task_id, 'status', p_status);
end;
$$;

revoke all on function public.update_my_task_status(uuid, text) from public, anon;
grant execute on function public.update_my_task_status(uuid, text) to authenticated;

-- People who can be added to projects: owners, staff and verified freelancers.
create or replace function public.list_assignable_people()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('projects.manage') then
    raise exception 'Only project managers can list assignable people.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(person order by person ->> 'name')
    from (
      select jsonb_build_object(
        'user_id', u.id,
        'name', nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''),
        'email', u.email,
        'kind', case
          when exists (select 1 from public.admin_users a where a.user_id = u.id) then 'owner'
          when exists (select 1 from public.staff_permissions s where s.user_id = u.id) then 'staff'
          else 'freelancer'
        end
      ) as person
      from auth.users u
      left join public.profiles p on p.id = u.id
      left join public.account_status st on st.user_id = u.id
      where not coalesce(st.is_suspended, false)
        and (
          exists (select 1 from public.admin_users a where a.user_id = u.id)
          or exists (select 1 from public.staff_permissions s where s.user_id = u.id)
          or (p.account_type = 'freelancer' and st.verification_status = 'verified')
        )
    ) people
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_assignable_people() from public, anon;
grant execute on function public.list_assignable_people() to authenticated;

------------------------------------------------------------------------------
-- Customer-safe workspace reads. Only the caller's own rows are returned and
-- internal fields (admin notes, token hashes, Paystack URLs) are excluded.
------------------------------------------------------------------------------
create or replace function public.get_my_service_requests()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(item order by created_at desc), '[]'::jsonb)
  from (
    select qr.created_at, jsonb_build_object(
      'id', qr.id,
      'order_id', qr.order_id,
      'order_number', co.order_number,
      'service', qr.service,
      'service_title', private.service_label(qr.service),
      'package_name', qr.package_name,
      'package_price_kes', qr.package_price_kes,
      'billing_period', coalesce(qr.billing_period, sc.billing_period, 'one_time'),
      'timeline', qr.timeline,
      'budget_range', qr.budget_range,
      'details', qr.details,
      'status', qr.status,
      'created_at', qr.created_at,
      'updated_at', qr.updated_at,
      'quotation', (
        select jsonb_build_object(
          'id', sq.id,
          'total_kes', sq.total_kes,
          'currency', sq.currency,
          'status', sq.status,
          'created_at', sq.created_at,
          'installments', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', i.id,
              'stage', i.stage,
              'percentage', i.percentage,
              'amount_kes', i.amount_kes,
              'status', i.status,
              'paid_at', i.paid_at,
              'link_expires_at', case when i.status = 'link_issued' then i.token_expires_at end,
              'refunded_kes', coalesce((
                select sum(r.amount_kes) from public.payment_refunds r where r.installment_id = i.id
              ), 0)
            ) order by case i.stage when 'deposit' then 1 when 'completion' then 2 else 3 end)
            from public.service_quote_installments i
            where i.service_quote_id = sq.id
          ), '[]'::jsonb)
        )
        from public.service_quotes sq
        where sq.quote_request_id = qr.id
      ),
      'project', (
        select jsonb_build_object('id', p.id, 'name', p.name, 'status', p.status, 'due_date', p.due_date)
        from public.projects p
        where p.quote_request_id = qr.id
      )
    ) as item
    from public.quote_requests qr
    left join public.customer_orders co on co.id = qr.order_id
    left join public.service_catalog sc on sc.service_key = qr.service
    where qr.user_id = (select auth.uid())
  ) requests
$$;

revoke all on function public.get_my_service_requests() from public, anon;
grant execute on function public.get_my_service_requests() to authenticated;

create or replace function public.get_my_payments()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(payment order by created_at desc), '[]'::jsonb)
  from (
    select a.created_at, jsonb_build_object(
      'source', 'service_quote',
      'reference', a.reference,
      'description', private.service_label(qr.service) || ' - ' || initcap(i.stage)
        || ' (' || trim(to_char(i.percentage, 'FM990')) || '%)',
      'amount_kes', a.amount_kes,
      'currency', a.currency,
      'status', a.status,
      'channel', a.channel,
      'receipt_number', a.receipt_number,
      'paid_at', a.paid_at,
      'created_at', a.created_at,
      'order_number', co.order_number,
      'request_id', qr.id,
      'test_mode', false,
      'refunded_kes', coalesce((
        select sum(r.amount_kes) from public.payment_refunds r where r.payment_reference = a.reference
      ), 0)
    ) as payment
    from public.service_quote_payment_attempts a
    join public.service_quote_installments i on i.id = a.installment_id
    join public.service_quotes sq on sq.id = i.service_quote_id
    join public.quote_requests qr on qr.id = sq.quote_request_id
    left join public.customer_orders co on co.id = qr.order_id
    where qr.user_id = (select auth.uid())
    union all
    select o.created_at, jsonb_build_object(
      'source', 'movie_shop',
      'reference', o.payment_reference,
      'description', 'Movie Shop - ' || o.product_title,
      'amount_kes', o.amount_kes,
      'currency', o.currency,
      'status', o.status,
      'channel', (
        select ma.channel from public.movie_shop_payment_attempts ma
        where ma.order_id = o.id and ma.status = 'paid'
        order by ma.paid_at desc nulls last limit 1
      ),
      'receipt_number', (
        select ma.receipt_number from public.movie_shop_payment_attempts ma
        where ma.order_id = o.id and ma.status = 'paid'
        order by ma.paid_at desc nulls last limit 1
      ),
      'paid_at', o.paid_at,
      'created_at', o.created_at,
      'order_number', null,
      'request_id', null,
      'test_mode', o.test_mode,
      'fulfillment_status', o.fulfillment_status,
      'refunded_kes', coalesce((
        select sum(r.amount_kes) from public.payment_refunds r where r.movie_order_id = o.id
      ), 0)
    ) as payment
    from public.movie_shop_orders o
    where o.user_id = (select auth.uid()) and o.payment_reference is not null
  ) payments
$$;

revoke all on function public.get_my_payments() from public, anon;
grant execute on function public.get_my_payments() to authenticated;

create or replace function public.get_my_projects()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(project order by created_at desc), '[]'::jsonb)
  from (
    select p.created_at, jsonb_build_object(
      'id', p.id,
      'name', p.name,
      'summary', p.summary,
      'status', p.status,
      'start_date', p.start_date,
      'due_date', p.due_date,
      'completed_at', p.completed_at,
      'service_title', (select private.service_label(qr.service) from public.quote_requests qr where qr.id = p.quote_request_id),
      'task_total', (select count(*) from public.project_tasks t where t.project_id = p.id),
      'task_done', (select count(*) from public.project_tasks t where t.project_id = p.id and t.status = 'done'),
      'milestones', coalesce((
        select jsonb_agg(jsonb_build_object(
          'title', t.title, 'status', t.status, 'due_date', t.due_date, 'completed_at', t.completed_at
        ) order by t.due_date nulls last, t.created_at)
        from public.project_tasks t
        where t.project_id = p.id and t.customer_visible
      ), '[]'::jsonb),
      'updates', coalesce((
        select jsonb_agg(jsonb_build_object('body', u.body, 'created_at', u.created_at) order by u.created_at desc)
        from (
          select u2.body, u2.created_at from public.project_updates u2
          where u2.project_id = p.id and u2.customer_visible
          order by u2.created_at desc limit 20
        ) u
      ), '[]'::jsonb)
    ) as project
    from public.projects p
    where p.customer_id = (select auth.uid())
  ) projects
$$;

revoke all on function public.get_my_projects() from public, anon;
grant execute on function public.get_my_projects() to authenticated;

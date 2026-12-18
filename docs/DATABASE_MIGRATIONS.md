# Database migrations

This file explains the Supabase migrations added for the Venus commerce platform.
It covers the order to apply them in, how they interact with the live database,
and what must be approved before anything touches production.

> **None of these migrations has been applied to production.** Apply them only
> after explicit approval from the Venus owner, and only after a successful run
> on a staging copy or Supabase branch. Never edit a migration once it has been
> applied anywhere. Make further changes in a new, later migration.

## Rules

1. **Never edit an applied migration.** History must show when each change
   really happened. Earlier migrations in `supabase/migrations/` stay as they are.
2. **Apply in filename order.** Each migration assumes the ones before it exist.
3. **Additive only.** The new migrations create tables, functions, policies and
   triggers. They do not drop customer data, and they do not loosen an existing
   policy. Where an existing function is replaced, the replacement keeps the old
   behaviour and adds checks.
4. **Server-side enforcement.** Every new write path is a `security definer`
   function with `set search_path = ''`. Each one checks the caller's
   permission, validates its input and writes to `public.audit_log`. The
   dashboards hide controls a person cannot use, but the database is what
   enforces access.

## Known production drift

Some changes were made to the live project by hand, so it differs from what the
repository's migration history alone would produce. The new migrations are
written to be correct on **both** the live project and a fresh database.

| Item | Live project | Repository history before this work | How the new migrations handle it |
|---|---|---|---|
| `private.log_change()` | Already repaired to read the row identity through JSONB | Read `new.id`, which fails on tables keyed by `user_id` (for example `account_status`) | `20261215090000` replaces the function **only if** the installed body still contains `new.id::text`. The live, hand-repaired version is left untouched. |
| `profiles.account_type` | `authenticated` has column `UPDATE` | No grant, so the `/account` role chooser failed on fresh databases | `20261215090000` records the same grant (a no-op on the live project). It adds a guard trigger: a direct API write may only set an unset account type to `client`, which is exactly what `assets/js/account.js` does. RPCs such as `complete_venus_oauth_profile()` and `submit_venus_team_application()`, the service role and administrators are unaffected. |
| `movie_shop_orders` updates | An admin `UPDATE` policy exists, but `authenticated` has `SELECT` only, so the admin "mark sent" buttons fail | Same | `20261215090000` adds `admin_set_movie_order_fulfilment()`. The admin page now calls this RPC instead of updating the table. Table privileges stay `SELECT`-only. |
| Admin user lists | `client_profiles` / `freelancer_profiles` embeds come back empty for admins | Same | `20261215090000` adds admin-only `SELECT` policies. Nothing becomes readable by visitors or other customers. |

## New migrations, in order

### 1. `20261215090000_repo_consistency_and_admin_access.sql` (audit items A–D)

- **A. Audit trigger.** Conditionally replaces `private.log_change()` with the
  JSONB identity lookup (see drift table).
- **B. Movie Shop fulfilment.** `public.admin_set_movie_order_fulfilment(order_id, status)`:
  - administrators only;
  - allowed moves are `blocked_pending_rights → awaiting_delivery → sent`;
  - the order must be paid, live (not test mode) and for a product with
    confirmed rights that is not test-only;
  - the row is locked during the change, and every change is audited.
- **C. Account type.** Records the column grant and adds the
  `profiles_guard_account_type` trigger.
- **D. Admin profile reads.** Two `SELECT` policies for administrators.

### 2. `20261215100000_staff_permissions_rbac.sql` (staff permissions)

- `public.staff_permissions (user_id, permission, note, granted_by, granted_at)`.
  - The available permissions are `analytics.view`, `finance.view`,
    `finance.manage`, `operations.manage`, `catalogue.manage`,
    `projects.manage`, `support.manage` and `users.view`.
- `private.has_permission(text)`:
  - owners (rows in `admin_users`) always pass;
  - staff pass only for permissions they were granted, and only while their
    account is not suspended.
- Owner-only RPCs, all audited: `admin_list_staff()`,
  `admin_grant_staff_permission(email, permission, note)` and
  `admin_revoke_staff_permission(user_id, permission)`.
- `public.my_staff_access()` tells the signed-in person their own access.
- Additive, permission-scoped read/update policies on quote requests,
  quotations, instalments, payment attempts, Movie Shop orders, the service
  catalogue, visitor messages and profile tables.
- **Grants nothing on deployment.** Every new policy is inert until an owner
  grants a permission, so effective access does not change when the migration
  is applied.

### 3. `20261215110000_customer_orders_notifications_refunds.sql` (storefront orders)

- `private.audit_row_change()`: records old and new values plus an optional
  reason (`venus.audit_reason`). It strips token hashes. It is attached to the
  service catalogue, quotations, Movie Shop products, workspace settings,
  customer orders and refunds.
- `public.workspace_settings`: one owner-managed row with `accept_service_orders`,
  `order_notice`, `support_email` and `support_phone`.
- `public.customer_orders` groups a storefront basket.
  - `submit_service_order(items, contact, notes)` validates every item against
    the live catalogue and snapshots the package price as an **indicative** price.
  - It creates one normal `quote_requests` row per item, so the existing review
    → quotation → 40/40/20 Paystack flow is reused unchanged.
  - Nothing is payable until Venus approves a quotation.
  - Rate limits: 1 order per minute and 5 per day per customer.
  - `cancel_my_order(order_id)` works only while every item is still new.
- `quote_requests` gains `order_id`, `package_name`, `package_price_kes` and
  `billing_period`. They are not part of the public insert grant. The
  per-email quote-form throttle no longer counts order items. The global limit
  is unchanged.
- `public.user_notifications`: in-app notifications written by triggers on
  request status, new quotations, instalment states and Movie Shop orders. The
  triggers are best effort: a failure never blocks a payment.
- `public.payment_refunds` and `record_payment_refund(...)`:
  - only staff with `finance.manage` can record a refund;
  - each refund must match a paid, live payment, and the total refunded is
    capped at the amount paid;
  - the refund is recorded after it has been processed in the Paystack
    dashboard, and the original payment's state is not rewritten.
- `save_service_catalog_entry(entry, reason)`: catalogue edits by
  `catalogue.manage`. A reason is mandatory and the edit is audited. Deleting
  is not offered; deactivate instead.

### 4. `20261215120000_projects_tasks_workspace_reads.sql` (projects and customer reads)

- Tables `projects`, `project_members`, `project_tasks` and `project_updates`.
  Nothing is seeded.
- Who can see what:
  - `projects.manage` holders manage everything;
  - members read their own projects and can post updates;
  - customers read their own project, plus the tasks and updates marked
    customer-visible.
- `update_my_task_status(task_id, status)`: only the task's assignee can use it.
- `list_assignable_people()`: returns owners, staff and verified freelancers.
- Customer-safe read RPCs: `get_my_service_requests()`, `get_my_payments()` and
  `get_my_projects()`. They never return token hashes, payment URLs or admin
  notes.

### 5. `20261215130000_admin_analytics_reports.sql` (dashboards)

- `admin_business_metrics(from, to)` requires `analytics.view`.
  - Figures come from real rows only. Live Movie Shop orders are counted;
    test-mode orders are excluded.
  - Days follow Africa/Nairobi time, and ranges are limited to 400 days.
- `admin_report_rows(kind, from, to)` returns CSV rows. Each report kind needs
  its own permission.
- `admin_user_directory(search, limit)` requires `users.view`. No documents or
  payment data are returned.
- `admin_integration_activity()` is owner only. It is derived from recorded
  events and never returns secrets.

### 6. `20261215150000_admin_request_funnel.sql` (dashboard funnel)

- `admin_request_funnel(from, to)` requires `analytics.view`; ranges are
  limited to 400 days.
- Read-only cohort funnel: requests created in the range → quoted → at least
  one milestone verified as paid (set only by server-side Paystack
  verification) → project created. Each stage is a subset of the one before.
- One new function; no table or policy changes. Until it is applied, the
  dashboard hides the funnel chart and shows the other figures.

## What depends on what

| Frontend feature | Needs migration | Behaviour before the migration is applied |
|---|---|---|
| Legacy admin → Movie orders "mark awaiting delivery / sent" | 1 | Shows the database error. The buttons already fail on the live project because of table privileges. |
| Storefront checkout (`/checkout`) | 3 | Shows "not enabled yet"; the basket is kept in the browser. |
| Customer workspace orders, requests, payments, projects, notifications | 3, 4 | Each page shows a "not enabled yet" state instead of failing. |
| Pay a quotation instalment from the workspace | 3, 4 and the `service-quote-customer-link` Edge Function | The Pay button reports that online payment is not enabled yet. Customers can still use the payment link Venus sends them. |
| Dashboards (`/admin/analytics`, `/admin/saas`, `/admin/pm`) | 2–5 | The dashboards show "not enabled yet". The legacy console at `/admin/` keeps working. |

## Applying them (after approval)

1. Confirm a recent backup or point-in-time recovery window for the project.
2. Create a Supabase branch or a staging project from production, then apply
   the migrations there in filename order:
   - with the Supabase CLI linked to the **staging** project:
     `supabase db push`;
   - or paste each file into the SQL editor, one at a time and in order.
3. Run the checks below on staging, then use the storefront, workspace and
   dashboards against staging.
4. With approval, repeat on production in the same order.
5. Deploy the `service-quote-customer-link` Edge Function. It uses the same
   secrets as `service-quote-create-link`; see `docs/PAYSTACK_SETUP.md`.
6. Deploy the frontend last.

### Checks after applying

```sql
-- Audit trigger: must not reference new.id directly
select pg_get_functiondef('private.log_change'::regproc) not like '%new.id::text%' as audit_trigger_ok;

-- No staff access granted by the migrations themselves
select count(*) = 0 as no_initial_staff from public.staff_permissions;

-- The new public functions exist and anon cannot run them
select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon_can_execute
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in (
  'admin_set_movie_order_fulfilment', 'submit_service_order', 'record_payment_refund',
  'admin_business_metrics', 'admin_grant_staff_permission', 'get_my_projects')
order by 1;
```

`anon_can_execute` must be `false` for every row.

## Automated tests

`npm test` builds an in-memory Postgres database with PGlite and applies the
Supabase stand-ins in `supabase/tests/supabase-shim.sql`, then every migration
in order. It then runs behavioural tests against RLS policies and RPCs as
anonymous visitors, customers, staff and owners.

The stand-ins cover only what the migrations need: roles, `auth.users`,
`auth.uid()` and storage tables. A pass therefore shows the SQL and access rules
behave as intended. It does not replace the staging run above.

## Reversing a migration

Each migration is additive. To reverse one, run in a single transaction:

- drop the functions, triggers and policies it created, in reverse filename order;
- drop the tables it created, only after exporting any rows that matter.

Do not reverse migration 1's account-type grant on the live project: the
existing `/account` role chooser depends on it.

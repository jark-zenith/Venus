-- Ivy assistant action approvals. Records are accessible only to the server-side service role.
create table if not exists public.ivy_action_requests (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null references auth.users(id) on delete cascade,
  action_type text not null check (action_type in (
    'update_team_application',
    'update_career_application',
    'update_quote_request',
    'update_visitor_message',
    'update_job_status',
    'update_contract_status',
    'update_account_status'
  )),
  action_payload jsonb not null check (jsonb_typeof(action_payload) = 'object'),
  summary text not null check (char_length(btrim(summary)) between 1 and 500),
  status text not null default 'pending' check (status in ('pending','approved','rejected','expired','executed','failed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  approved_at timestamptz,
  rejected_at timestamptz,
  executed_at timestamptz,
  result_summary text check (result_summary is null or char_length(result_summary) <= 500),
  constraint ivy_action_expiry_after_creation check (expires_at > created_at)
);

create index if not exists ivy_action_requests_admin_history_idx
  on public.ivy_action_requests (admin_user_id, created_at desc);
create index if not exists ivy_action_requests_pending_idx
  on public.ivy_action_requests (admin_user_id, expires_at)
  where status = 'pending';

alter table public.ivy_action_requests enable row level security;
revoke all on public.ivy_action_requests from public, anon, authenticated;

comment on table public.ivy_action_requests is
  'Server-managed, short-lived approval queue for Ivy AI admin actions. No direct browser access; the Edge Function verifies admin identity and executes allow-listed actions after approval.';

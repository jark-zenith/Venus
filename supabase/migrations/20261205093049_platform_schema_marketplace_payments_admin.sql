-- Venus platform schema: marketplace, payments (M-Pesa), admin, audit, consent. All tables use RLS.
create table public.account_status (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  verification_status text not null default 'pending' check (verification_status in ('pending','verified','rejected')),
  is_suspended boolean not null default false,
  updated_at timestamptz not null default now()
);
create table public.admin_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 5 and 140),
  description text not null check (char_length(description) between 20 and 8000),
  category text not null check (char_length(category) between 2 and 60),
  budget_kes integer not null check (budget_kes between 100 and 10000000),
  status text not null default 'draft' check (status in ('draft','open','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  freelancer_id uuid not null references public.profiles (id) on delete cascade,
  cover_letter text not null check (char_length(cover_letter) between 20 and 4000),
  bid_kes integer not null check (bid_kes between 100 and 10000000),
  status text not null default 'pending' check (status in ('pending','shortlisted','accepted','rejected','withdrawn')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (job_id, freelancer_id)
);
create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete restrict,
  proposal_id uuid unique references public.proposals (id) on delete restrict,
  client_id uuid not null references public.profiles (id) on delete restrict,
  freelancer_id uuid not null references public.profiles (id) on delete restrict,
  amount_kes integer not null check (amount_kes >= 100),
  status text not null default 'pending' check (status in ('pending','active','completed','disputed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Payments are written only by Edge Functions (service role). Full phone numbers are never stored.
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.contracts (id) on delete restrict,
  payer_id uuid not null references public.profiles (id) on delete restrict,
  amount_kes integer not null check (amount_kes between 1 and 250000),
  phone_last4 text check (phone_last4 ~ '^[0-9]{4}$'),
  provider text not null default 'mpesa',
  merchant_request_id text,
  checkout_request_id text unique,
  mpesa_receipt text unique,
  status text not null default 'initiated' check (status in ('initiated','pending','succeeded','failed','cancelled','timeout')),
  result_code integer,
  result_desc text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.mpesa_callbacks (
  id bigint generated always as identity primary key,
  checkout_request_id text,
  payload jsonb not null,
  received_at timestamptz not null default now()
);
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  doc text not null check (doc in ('terms','privacy','cookies')),
  version text not null check (char_length(version) <= 40),
  accepted_at timestamptz not null default now(),
  unique (user_id, doc, version)
);
create index jobs_client_idx on public.jobs (client_id);
create index jobs_open_idx on public.jobs (created_at desc) where status = 'open';
create index proposals_job_idx on public.proposals (job_id);
create index proposals_freelancer_idx on public.proposals (freelancer_id);
create index contracts_client_idx on public.contracts (client_id);
create index contracts_freelancer_idx on public.contracts (freelancer_id);
create index payments_contract_idx on public.payments (contract_id);
create index payments_payer_idx on public.payments (payer_id);
create index audit_created_idx on public.audit_log (created_at desc);

-- Helpers live in the private schema (not exposed through the API).
create function private.is_admin() returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.admin_users where user_id = (select auth.uid())) $$;
create function private.account_type() returns text language sql stable security definer set search_path = ''
as $$ select account_type from public.profiles where id = (select auth.uid()) $$;
create function private.is_active() returns boolean language sql stable security definer set search_path = ''
as $$ select not coalesce((select is_suspended from public.account_status where user_id = (select auth.uid())), false) $$;
create function private.touch_updated_at() returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at = now(); return new; end $$;
create function private.create_account_status() returns trigger language plpgsql security definer set search_path = ''
as $$ begin insert into public.account_status (user_id) values (new.id) on conflict do nothing; return new; end $$;
create function private.log_change() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  insert into public.audit_log (actor_id, action, entity, entity_id, meta)
  values ((select auth.uid()), tg_op, tg_table_name, coalesce(new.id::text, new.user_id::text), jsonb_build_object('new', to_jsonb(new) - 'cover_letter'));
  return new;
end $$;
revoke all on function private.is_admin(), private.account_type(), private.is_active(), private.touch_updated_at(), private.create_account_status(), private.log_change() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_admin(), private.account_type(), private.is_active() to authenticated;

create trigger profiles_create_status after insert on public.profiles for each row execute function private.create_account_status();
insert into public.account_status (user_id) select id from public.profiles on conflict do nothing;
create trigger jobs_touch before update on public.jobs for each row execute function private.touch_updated_at();
create trigger proposals_touch before update on public.proposals for each row execute function private.touch_updated_at();
create trigger contracts_touch before update on public.contracts for each row execute function private.touch_updated_at();
create trigger payments_touch before update on public.payments for each row execute function private.touch_updated_at();
create trigger account_status_touch before update on public.account_status for each row execute function private.touch_updated_at();
create trigger contracts_audit after update on public.contracts for each row execute function private.log_change();
create trigger account_status_audit after update on public.account_status for each row execute function private.log_change();

alter table public.account_status enable row level security;
alter table public.admin_users enable row level security;
alter table public.jobs enable row level security;
alter table public.proposals enable row level security;
alter table public.contracts enable row level security;
alter table public.payments enable row level security;
alter table public.mpesa_callbacks enable row level security;
alter table public.audit_log enable row level security;
alter table public.consents enable row level security;
revoke all on table public.account_status, public.admin_users, public.jobs, public.proposals, public.contracts, public.payments, public.mpesa_callbacks, public.audit_log, public.consents from public, anon, authenticated;

grant select on public.account_status to authenticated;
grant update (verification_status, is_suspended) on public.account_status to authenticated;
create policy "Read own status or admin" on public.account_status for select to authenticated using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "Admins update status" on public.account_status for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "Admins read all profiles" on public.profiles for select to authenticated using ((select private.is_admin()));

grant select on public.jobs to anon, authenticated;
grant insert (client_id, title, description, category, budget_kes, status), update (title, description, category, budget_kes, status), delete on public.jobs to authenticated;
create policy "Anyone can view open jobs" on public.jobs for select to anon, authenticated using (status = 'open');
create policy "Clients see own jobs" on public.jobs for select to authenticated using (client_id = (select auth.uid()));
create policy "Admins read jobs" on public.jobs for select to authenticated using ((select private.is_admin()));
create policy "Clients create jobs" on public.jobs for insert to authenticated with check (client_id = (select auth.uid()) and (select private.account_type()) = 'client' and (select private.is_active()) and status in ('draft','open'));
create policy "Clients edit own jobs" on public.jobs for update to authenticated using (client_id = (select auth.uid()) and (select private.is_active())) with check (client_id = (select auth.uid()));
create policy "Admins edit jobs" on public.jobs for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Clients delete own drafts" on public.jobs for delete to authenticated using (client_id = (select auth.uid()) and status = 'draft');

grant select on public.proposals to authenticated;
grant insert (job_id, freelancer_id, cover_letter, bid_kes), update (status) on public.proposals to authenticated;
create policy "Parties and admins read proposals" on public.proposals for select to authenticated using (freelancer_id = (select auth.uid()) or exists (select 1 from public.jobs j where j.id = job_id and j.client_id = (select auth.uid())) or (select private.is_admin()));
create policy "Freelancers submit proposals" on public.proposals for insert to authenticated with check (freelancer_id = (select auth.uid()) and (select private.account_type()) = 'freelancer' and (select private.is_active()) and exists (select 1 from public.jobs j where j.id = job_id and j.status = 'open'));
create policy "Freelancers withdraw proposals" on public.proposals for update to authenticated using (freelancer_id = (select auth.uid()) and status in ('pending','shortlisted')) with check (freelancer_id = (select auth.uid()) and status = 'withdrawn');
create policy "Clients shortlist or reject" on public.proposals for update to authenticated using (status in ('pending','shortlisted') and exists (select 1 from public.jobs j where j.id = job_id and j.client_id = (select auth.uid()))) with check (status in ('shortlisted','rejected'));

grant select on public.contracts to authenticated;
grant update (status) on public.contracts to authenticated;
create policy "Parties and admins read contracts" on public.contracts for select to authenticated using (client_id = (select auth.uid()) or freelancer_id = (select auth.uid()) or (select private.is_admin()));
create policy "Admins update contracts" on public.contracts for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

grant select on public.payments to authenticated;
create policy "Payer, payee and admins read payments" on public.payments for select to authenticated using (payer_id = (select auth.uid()) or exists (select 1 from public.contracts c where c.id = contract_id and c.freelancer_id = (select auth.uid())) or (select private.is_admin()));

grant select on public.audit_log to authenticated;
create policy "Admins read audit log" on public.audit_log for select to authenticated using ((select private.is_admin()));

grant select, insert (user_id, doc, version) on public.consents to authenticated;
create policy "Users read own consents" on public.consents for select to authenticated using (user_id = (select auth.uid()));
create policy "Users record own consents" on public.consents for insert to authenticated with check (user_id = (select auth.uid()));

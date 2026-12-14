-- Venus Digital Solutions catalog and milestone-based quote payments.
-- Existing marketplace payments remain separate and M-Pesa remains unchanged.

create table if not exists public.service_catalog (
  id uuid primary key default gen_random_uuid(),
  service_key text not null unique,
  title text not null,
  description text not null,
  category text not null,
  icon text not null default '💡',
  billing_period text not null default 'one_time'
    check (billing_period in ('one_time', 'monthly')),
  packages jsonb not null default '[]'::jsonb
    check (jsonb_typeof(packages) = 'array'),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.service_quotes (
  id uuid primary key default gen_random_uuid(),
  quote_request_id uuid not null unique
    references public.quote_requests(id) on delete restrict,
  total_kes integer not null check (total_kes >= 15),
  total_usd numeric(12,2) not null check (total_usd > 0),
  fx_rate numeric(14,6) not null check (fx_rate > 0),
  fx_date date not null,
  currency text not null default 'KES' check (currency = 'KES'),
  status text not null default 'awaiting_deposit'
    check (status in ('awaiting_deposit', 'in_progress', 'completed', 'handed_over', 'cancelled')),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.service_quote_installments (
  id uuid primary key default gen_random_uuid(),
  service_quote_id uuid not null
    references public.service_quotes(id) on delete cascade,
  stage text not null check (stage in ('deposit', 'completion', 'handover')),
  percentage numeric(5,2) not null check (percentage in (40, 40, 20)),
  amount_kes integer not null check (amount_kes >= 3),
  status text not null default 'locked'
    check (status in ('locked', 'due', 'link_issued', 'pending', 'paid', 'failed', 'cancelled')),
  token_hash text,
  token_expires_at timestamptz,
  paystack_reference text unique,
  authorization_url text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (service_quote_id, stage)
);

create table if not exists public.service_quote_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  installment_id uuid not null references public.service_quote_installments(id) on delete cascade,
  provider text not null default 'paystack' check (provider = 'paystack'),
  reference text not null unique,
  amount_kes integer not null check (amount_kes >= 3),
  currency text not null default 'KES' check (currency = 'KES'),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'abandoned')),
  authorization_url text,
  transaction_id numeric(20,0),
  channel text,
  receipt_number text,
  gateway_response text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists service_catalog_active_sort_idx
  on public.service_catalog (is_active, sort_order);
create index if not exists service_quotes_request_idx
  on public.service_quotes (quote_request_id);
create index if not exists service_quote_installments_quote_idx
  on public.service_quote_installments (service_quote_id, stage);
create index if not exists service_quote_installments_reference_idx
  on public.service_quote_installments (paystack_reference)
  where paystack_reference is not null;
create index if not exists service_quote_payment_attempts_installment_idx
  on public.service_quote_payment_attempts (installment_id, created_at desc);
create unique index if not exists service_quote_installments_token_hash_idx
  on public.service_quote_installments (token_hash) where token_hash is not null;

create or replace function private.touch_service_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists service_catalog_touch_updated_at on public.service_catalog;
create trigger service_catalog_touch_updated_at
before update on public.service_catalog
for each row execute function private.touch_service_updated_at();

drop trigger if exists service_quotes_touch_updated_at on public.service_quotes;
create trigger service_quotes_touch_updated_at
before update on public.service_quotes
for each row execute function private.touch_service_updated_at();

drop trigger if exists service_quote_installments_touch_updated_at on public.service_quote_installments;
create trigger service_quote_installments_touch_updated_at
before update on public.service_quote_installments
for each row execute function private.touch_service_updated_at();

drop trigger if exists service_quote_payment_attempts_touch_updated_at on public.service_quote_payment_attempts;
create trigger service_quote_payment_attempts_touch_updated_at
before update on public.service_quote_payment_attempts
for each row execute function private.touch_service_updated_at();

create or replace function private.create_service_quote_installments()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  request_status text;
  deposit_amount integer;
  completion_amount integer;
  handover_amount integer;
begin
  select status into request_status
  from public.quote_requests
  where id = new.quote_request_id;

  if request_status is distinct from 'won' then
    raise exception 'A service payment schedule can only be created for an accepted quote request.';
  end if;

  deposit_amount := round(new.total_kes * 0.40)::integer;
  completion_amount := round(new.total_kes * 0.40)::integer;
  handover_amount := new.total_kes - deposit_amount - completion_amount;

  if least(deposit_amount, completion_amount, handover_amount) < 3 then
    raise exception 'Each installment must meet Paystack''s KES 3 minimum.';
  end if;

  insert into public.service_quote_installments
    (service_quote_id, stage, percentage, amount_kes, status)
  values
    (new.id, 'deposit', 40, deposit_amount, 'due'),
    (new.id, 'completion', 40, completion_amount, 'locked'),
    (new.id, 'handover', 20, handover_amount, 'locked');

  return new;
end;
$$;

drop trigger if exists service_quote_create_installments on public.service_quotes;
create trigger service_quote_create_installments
after insert on public.service_quotes
for each row execute function private.create_service_quote_installments();

create or replace function private.sync_service_quote_after_handover_payment()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    if new.stage = 'deposit' then
      update public.service_quotes
        set status = 'in_progress'
        where id = new.service_quote_id and status = 'awaiting_deposit';
    elsif new.stage = 'handover' then
      update public.service_quotes
        set status = 'handed_over'
        where id = new.service_quote_id and status <> 'cancelled';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists service_quote_handover_paid on public.service_quote_installments;
create trigger service_quote_handover_paid
after update of status on public.service_quote_installments
for each row execute function private.sync_service_quote_after_handover_payment();

alter table public.service_catalog enable row level security;
alter table public.service_quotes enable row level security;
alter table public.service_quote_installments enable row level security;
alter table public.service_quote_payment_attempts enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'service_catalog'
      and policyname = 'Public read active service catalog'
  ) then
    create policy "Public read active service catalog"
      on public.service_catalog for select to anon, authenticated
      using (is_active or (select private.is_admin()));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'service_catalog'
      and policyname = 'Admins manage service catalog'
  ) then
    create policy "Admins manage service catalog"
      on public.service_catalog for all to authenticated
      using ((select private.is_admin()))
      with check ((select private.is_admin()));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'service_quotes'
      and policyname = 'Admins manage service quotes'
  ) then
    create policy "Admins manage service quotes"
      on public.service_quotes for all to authenticated
      using ((select private.is_admin()))
      with check ((select private.is_admin()));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'service_quote_installments'
      and policyname = 'Admins manage service quote installments'
  ) then
    create policy "Admins manage service quote installments"
      on public.service_quote_installments for all to authenticated
      using ((select private.is_admin()))
      with check ((select private.is_admin()));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'service_quote_payment_attempts'
      and policyname = 'Admins read service quote payment attempts'
  ) then
    create policy "Admins read service quote payment attempts"
      on public.service_quote_payment_attempts for select to authenticated
      using ((select private.is_admin()));
  end if;
end;
$$;

grant select on public.service_catalog to anon, authenticated;
grant insert, update, delete on public.service_catalog to authenticated;
grant select, insert, update on public.service_quotes to authenticated;
grant select, update on public.service_quote_installments to authenticated;
grant select on public.service_quote_payment_attempts to authenticated;

-- Seed the current website catalog once. Admin edits are never overwritten by re-running this seed.
insert into public.service_catalog
  (service_key, title, description, category, icon, billing_period, packages, sort_order, is_active)
values
  ('website', 'Website design & development',
   'Fast, mobile-friendly business and personal websites, from landing pages to full company sites.',
   'Web development', '🌐', 'one_time',
   jsonb_build_array(
     jsonb_build_object('name','Core','price_kes',45000,'description','Focused landing page'),
     jsonb_build_object('name','Growth','price_kes',120000,'description','Multi-page business site'),
     jsonb_build_object('name','Advanced','price_kes',250000,'description','Custom, feature-rich site')
   ), 10, true),
  ('web-app', 'Web apps & dashboards',
   'Custom systems, portals and admin dashboards connected to your data.',
   'Custom software', '🖥️', 'one_time',
   jsonb_build_array(
     jsonb_build_object('name','Core','price_kes',150000,'description','Focused portal or dashboard'),
     jsonb_build_object('name','Growth','price_kes',400000,'description','Multi-workflow web app'),
     jsonb_build_object('name','Advanced','price_kes',900000,'description','Complex connected system')
   ), 20, true),
  ('mobile-app', 'Mobile apps',
   'Android and iOS apps for your customers or your team.',
   'Mobile development', '📱', 'one_time',
   jsonb_build_array(
     jsonb_build_object('name','Core','price_kes',250000,'description','Simple app experience'),
     jsonb_build_object('name','Growth','price_kes',650000,'description','Accounts and integrations'),
     jsonb_build_object('name','Advanced','price_kes',1500000,'description','Complex app ecosystem')
   ), 30, true),
  ('ecommerce', 'E-commerce & payments',
   'Online shops with M-Pesa and card payment integration.',
   'Online commerce', '🛒', 'one_time',
   jsonb_build_array(
     jsonb_build_object('name','Core','price_kes',120000,'description','Essential online store'),
     jsonb_build_object('name','Growth','price_kes',300000,'description','Store with richer workflows'),
     jsonb_build_object('name','Advanced','price_kes',650000,'description','Custom commerce experience')
   ), 40, true),
  ('ui-ux', 'UI/UX design',
   'Clear, modern interfaces designed around your users and product goals.',
   'Product design', '✳️', 'one_time',
   jsonb_build_array(
     jsonb_build_object('name','Core','price_kes',40000,'description','Focused page or flow'),
     jsonb_build_object('name','Growth','price_kes',120000,'description','Multi-screen experience'),
     jsonb_build_object('name','Advanced','price_kes',250000,'description','Full product design system')
   ), 50, true),
  ('branding', 'Branding & logos',
   'Logos, colour palettes and brand guides that look professional everywhere.',
   'Brand identity', '🎨', 'one_time',
   jsonb_build_array(
     jsonb_build_object('name','Core','price_kes',25000,'description','Logo direction'),
     jsonb_build_object('name','Growth','price_kes',60000,'description','Logo and visual identity'),
     jsonb_build_object('name','Advanced','price_kes',120000,'description','Extended brand guidelines')
   ), 60, true),
  ('ai', 'AI chatbots & automation',
   'Smart assistants and workflow automation that save your team time.',
   'AI & automation', '🤖', 'one_time',
   jsonb_build_array(
     jsonb_build_object('name','Core','price_kes',80000,'description','Focused chatbot or workflow'),
     jsonb_build_object('name','Growth','price_kes',200000,'description','Connected business automation'),
     jsonb_build_object('name','Advanced','price_kes',500000,'description','Multi-system AI solution')
   ), 70, true),
  ('marketing-seo', 'Digital marketing & SEO',
   'Search optimisation, content and social campaigns that help bring in customers.',
   'Monthly service', '📈', 'monthly',
   jsonb_build_array(
     jsonb_build_object('name','Core','price_kes',35000,'description','Focused channel support'),
     jsonb_build_object('name','Growth','price_kes',75000,'description','Ongoing multi-activity plan'),
     jsonb_build_object('name','Advanced','price_kes',150000,'description','Broader growth programme')
   ), 80, true),
  ('cloud-devops', 'Cloud & DevOps',
   'Reliable hosting setup, deployment pipelines, backups and monitoring.',
   'Infrastructure', '☁️', 'one_time',
   jsonb_build_array(
     jsonb_build_object('name','Core','price_kes',50000,'description','Initial setup and launch'),
     jsonb_build_object('name','Growth','price_kes',150000,'description','Automated delivery and backups'),
     jsonb_build_object('name','Advanced','price_kes',350000,'description','Resilient multi-service setup')
   ), 90, true),
  ('security', 'Cybersecurity',
   'Security reviews and hardening for your websites, apps and networks.',
   'Security', '🛡️', 'one_time',
   jsonb_build_array(
     jsonb_build_object('name','Core','price_kes',60000,'description','Focused security review'),
     jsonb_build_object('name','Growth','price_kes',180000,'description','Review and hardening plan'),
     jsonb_build_object('name','Advanced','price_kes',450000,'description','Broader systems assessment')
   ), 100, true),
  ('it-support', 'Networking & IT support',
   'Office networks, setup and ongoing technical support.',
   'Technical support', '🧰', 'one_time',
   jsonb_build_array(
     jsonb_build_object('name','Core','price_kes',25000,'description','Focused setup or support'),
     jsonb_build_object('name','Growth','price_kes',80000,'description','Broader office setup'),
     jsonb_build_object('name','Advanced','price_kes',180000,'description','Multi-area IT engagement')
   ), 110, true),
  ('other', 'Custom project enquiry',
   'Tell us what you need and Venus will confirm whether it can help.',
   'Custom request', '💡', 'one_time', '[]'::jsonb, 120, true)
on conflict (service_key) do nothing;

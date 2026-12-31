-- Owner-only Gemma → Grok Bot handoffs. Replies are written by Grok Bot through
-- its own privileged Supabase connection. Browser clients can read and insert
-- their own pending rows; they cannot update replies or statuses.

begin;

create table public.grok_handoffs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  admin_email text not null check (char_length(btrim(admin_email)) between 3 and 254),
  task text not null check (char_length(btrim(task)) between 3 and 4000),
  context jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'done', 'needs_approval', 'failed')),
  reply text,
  replied_at timestamptz,
  error text
);

comment on table public.grok_handoffs is
  'Owner-only tasks Gemma hands to the external Grok Bot assistant. Grok Bot writes status, reply and replied_at.';

create index grok_handoffs_created_at_idx on public.grok_handoffs (created_at desc);
create index grok_handoffs_created_by_idx on public.grok_handoffs (created_by, created_at desc);
create index grok_handoffs_status_idx on public.grok_handoffs (status, created_at desc);

alter table public.grok_handoffs enable row level security;
alter table public.grok_handoffs replica identity full;

revoke all on table public.grok_handoffs from public, anon, authenticated;
grant select, insert on table public.grok_handoffs to authenticated;
grant all on table public.grok_handoffs to service_role;

create policy "Owner admins read Grok Bot handoffs"
  on public.grok_handoffs
  for select
  to authenticated
  using (
    exists (
      select 1 from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

create policy "Owner admins insert Grok Bot handoffs"
  on public.grok_handoffs
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.admin_users a
      where a.user_id = (select auth.uid())
    )
    and created_by = (select auth.uid())
    and status = 'pending'
    and reply is null
    and replied_at is null
    and error is null
  );

do $publication$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'grok_handoffs'
     ) then
    alter publication supabase_realtime add table public.grok_handoffs;
  end if;
end;
$publication$;

commit;

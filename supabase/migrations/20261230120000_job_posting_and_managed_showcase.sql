-- Venus job briefs and owner-managed homepage showcase
alter table public.jobs
  add column if not exists required_skills text[] not null default '{}'::text[],
  add column if not exists deadline date,
  add column if not exists work_arrangement text,
  add column if not exists experience_level text,
  add column if not exists estimated_duration text,
  add column if not exists attachments jsonb not null default '[]'::jsonb;

alter table public.jobs
  add constraint jobs_work_arrangement_check
  check (work_arrangement is null or work_arrangement in ('remote','onsite','hybrid')) not valid;
alter table public.jobs validate constraint jobs_work_arrangement_check;

create table if not exists public.hero_showcase_items (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 160),
  category text not null default 'Venus',
  description text not null default '' check (char_length(description) <= 2000),
  media_type text not null default 'image' check (media_type in ('image','video','poster')),
  media_path text,
  poster_path text,
  destination_url text not null default '/',
  cta_label text not null default 'Explore' check (char_length(btrim(cta_label)) between 1 and 48),
  is_active boolean not null default true,
  display_order integer not null default 0,
  duration_seconds integer not null default 5 check (duration_seconds between 3 and 30),
  is_sponsored boolean not null default false,
  sponsor_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hero_showcase_destination_check check (destination_url ~ '^(https://|/)')
);

alter table public.hero_showcase_items enable row level security;
drop policy if exists "Public can view active homepage showcase" on public.hero_showcase_items;
create policy "Public can view active homepage showcase"
  on public.hero_showcase_items for select to anon, authenticated
  using (is_active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()));
drop policy if exists "Venus admins manage homepage showcase" on public.hero_showcase_items;
create policy "Venus admins manage homepage showcase"
  on public.hero_showcase_items for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
 ('job-attachments','job-attachments',false,15728640,
  array['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png','image/webp']),
 ('hero-showcase','hero-showcase',true,52428800,
  array['image/jpeg','image/png','image/webp','video/mp4','video/webm'])
on conflict (id) do nothing;

drop policy if exists "Clients upload own job attachments" on storage.objects;
create policy "Clients upload own job attachments" on storage.objects for insert to authenticated
with check (bucket_id = 'job-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "Clients and admins read job attachments" on storage.objects;
create policy "Clients and admins read job attachments" on storage.objects for select to authenticated
using (bucket_id = 'job-attachments' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin())));
drop policy if exists "Clients delete own job attachments" on storage.objects;
create policy "Clients delete own job attachments" on storage.objects for delete to authenticated
using (bucket_id = 'job-attachments' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin())));

drop policy if exists "Public can view homepage showcase media" on storage.objects;
create policy "Public can view homepage showcase media" on storage.objects for select to anon, authenticated
using (bucket_id = 'hero-showcase');
drop policy if exists "Venus admins upload homepage showcase media" on storage.objects;
create policy "Venus admins upload homepage showcase media" on storage.objects for insert to authenticated
with check (bucket_id = 'hero-showcase' and (select private.is_admin()));
drop policy if exists "Venus admins update homepage showcase media" on storage.objects;
create policy "Venus admins update homepage showcase media" on storage.objects for update to authenticated
using (bucket_id = 'hero-showcase' and (select private.is_admin()))
with check (bucket_id = 'hero-showcase' and (select private.is_admin()));
drop policy if exists "Venus admins delete homepage showcase media" on storage.objects;
create policy "Venus admins delete homepage showcase media" on storage.objects for delete to authenticated
using (bucket_id = 'hero-showcase' and (select private.is_admin()));

insert into public.hero_showcase_items (title,category,description,media_type,destination_url,cta_label,display_order,is_active)
select v.title,v.category,v.description,'image',v.destination_url,v.cta_label,v.display_order,true
from (values
 ('Post a Job','CLIENT WORK','Share your project brief, budget and requirements. Venus reviews the request and follows up with suitable next steps.','/workspace/job-submit','Post a job',10),
 ('Host a Meeting in 3D','VIRTUAL VENUE','Explore the Venus Tower and create a private virtual meeting room for your guests.','/host-meeting','Host a meeting',20),
 ('Explore Venus Services','DIGITAL SERVICES','Discover websites, software, mobile apps, AI automation, cloud and creative services from Venus.','/services','Explore services',30),
 ('Shop Technology','VENUS SHOP','Browse electronics and technology products and request a quotation from Venus.','/shop','Visit the shop',40),
 ('Explore Movie Shop','MOVIE SHOP','Browse the Venus Movie Shop catalogue and send a purchase enquiry.','/movie-shop','Visit Movie Shop',50)
) as v(title,category,description,destination_url,cta_label,display_order)
where not exists (select 1 from public.hero_showcase_items);

-- Users ask for upgrades to the city; the owner answers. Target project: Earth 3000 (tfymvstmvnchbmiyanzp) only.
create table public.upgrade_requests (
  id bigint generated always as identity primary key, user_id uuid not null references public.profiles (id) on delete cascade,
  topic text not null check (topic in ('city','buildings','transport','account','ai','other')), body text not null check (char_length(body) between 5 and 600),
  status text not null default 'new' check (status in ('new','planned','done','declined')), answer text check (char_length(answer) <= 300), created_at timestamptz not null default now(), answered_at timestamptz
);
create index upgrade_requests_user on public.upgrade_requests (user_id, created_at desc); create index upgrade_requests_status on public.upgrade_requests (status, created_at);
alter table public.upgrade_requests enable row level security;
revoke all on public.upgrade_requests from public, anon, authenticated;

create function public.send_upgrade_request(p_topic text, p_body text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_user(); t text := btrim(coalesce(p_body, ''));
begin
  if char_length(t) not between 5 and 600 then raise exception 'Write between 5 and 600 characters' using errcode = '22023'; end if;
  if p_topic is null or p_topic not in ('city','buildings','transport','account','ai','other') then raise exception 'Choose what it is about' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('request:' || v, 0));
  if (select count(*) from public.upgrade_requests where user_id = v and created_at > now() - interval '1 day') >= 5 then raise exception 'You can send 5 requests a day. Please come back tomorrow' using errcode = 'P0002'; end if;
  insert into public.upgrade_requests (user_id, topic, body) values (v, p_topic, t);
end $$;
create function public.my_upgrade_requests() returns table (id bigint, topic text, body text, status text, answer text, created_at timestamptz) language sql stable security definer set search_path = '' as $$
  select r.id, r.topic, r.body, r.status, r.answer, r.created_at from public.upgrade_requests r where r.user_id = auth.uid() order by r.id desc limit 50
$$;
create function public.admin_upgrade_requests() returns table (id bigint, topic text, body text, status text, answer text, created_at timestamptz, asker text) language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query select r.id, r.topic, r.body, r.status, r.answer, r.created_at, p.display_name::text from public.upgrade_requests r join public.profiles p on p.id = r.user_id order by case r.status when 'new' then 0 when 'planned' then 1 else 2 end, r.id desc limit 300;
end $$;
create function public.admin_answer_request(p_id bigint, p_status text, p_answer text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin(); a text := nullif(btrim(coalesce(p_answer, '')), '');
begin
  if p_status is null or p_status not in ('planned','done','declined') then raise exception 'Choose planned, done or declined' using errcode = '22023'; end if;
  if char_length(a) > 300 then raise exception 'Keep the answer under 300 characters' using errcode = '22023'; end if;
  update public.upgrade_requests set status = p_status, answer = a, answered_at = now() where id = p_id; if not found then raise exception 'Request not found'; end if;
  perform private.note_admin(v, 'answer_request', p_id::text, jsonb_build_object('status', p_status, 'answer', a));
end $$;
revoke all on function public.send_upgrade_request(text,text), public.my_upgrade_requests(), public.admin_upgrade_requests(), public.admin_answer_request(bigint,text,text) from public, anon, authenticated;
grant execute on function public.send_upgrade_request(text,text), public.my_upgrade_requests(), public.admin_upgrade_requests(), public.admin_answer_request(bigint,text,text) to authenticated;

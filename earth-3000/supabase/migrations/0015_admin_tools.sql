-- More tools for the city's owner. Target project: Earth 3000 (tfymvstmvnchbmiyanzp) only.
-- Every function checks private.require_admin() first, and every change is written to admin_log.

-- One short message shown to everyone in the city, guests included.
create table public.city_notice (id boolean primary key default true check (id), body text not null default '' check (char_length(body) <= 200), updated_at timestamptz not null default now());
insert into public.city_notice default values;
alter table public.city_notice enable row level security;
revoke all on public.city_notice from public, anon, authenticated;
grant select on public.city_notice to anon, authenticated;
create policy "notice is public" on public.city_notice for select to anon, authenticated using (true);
create function public.admin_set_notice(p_body text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin(); v_body text := btrim(coalesce(p_body, ''));
begin
  if char_length(v_body) > 200 or v_body ~ '[[:cntrl:]<>]' then raise exception 'Use up to 200 plain characters' using errcode = '22023'; end if;
  update public.city_notice set body = v_body, updated_at = now() where id;
  perform private.note_admin(v, 'set_notice', 'city', jsonb_build_object('text', v_body));
end $$;

create function public.admin_today() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare d timestamptz := date_trunc('day', now() at time zone 'Africa/Nairobi') at time zone 'Africa/Nairobi';
begin
  perform private.require_admin();
  return jsonb_build_object('new_today', (select count(*) from auth.users where created_at >= d), 'new_week', (select count(*) from auth.users where created_at >= now() - interval '7 days'),
    'locked', (select count(*) from public.account_locks), 'rides_today', (select count(*) from public.purchases where kind = 'travel' and created_at >= d),
    'offices_let', (select count(*) from public.office_lets where ends_at > now()), 'paid_topups', (select count(*) from public.topups where status = 'paid'), 'review_topups', (select count(*) from public.topups where status = 'review'),
    'spent_week', coalesce((select jsonb_object_agg(kind, s) from (select kind, sum(credits) s from public.purchases where created_at >= now() - interval '7 days' and not unlimited group by kind) q), '{}'));
end $$;

create function public.admin_user_detail(p_user uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'buildings', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', coalesce(e.name, b.public_name)) order by b.id) from public.buildings b left join public.enterprises e on e.id = b.enterprise_id where b.owner_id = p_user), '[]'),
    'businesses', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'suspended', e.suspended) order by e.name) from public.enterprises e where e.owner_id = p_user), '[]'),
    'offices', coalesce((select jsonb_agg(jsonb_build_object('building', o.building_id, 'office', o.office, 'name', o.name, 'ends_at', o.ends_at) order by o.ends_at) from public.office_lets o where o.tenant_id = p_user and o.ends_at > now()), '[]'),
    'ledger', coalesce((select jsonb_agg(to_jsonb(l) order by l.id desc) from (select id, amount, kind, reference, note, created_at from public.wallet_ledger where user_id = p_user order by id desc limit 30) l), '[]'));
end $$;

create function public.admin_offices() returns table (building_id text, building text, owner text, office text, name text, tenant text, rent_credits bigint, ends_at timestamptz) language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query select o.building_id, coalesce(e.name, b.public_name)::text, p.display_name::text, o.office, o.name, t.display_name::text, o.rent_credits, o.ends_at
    from public.office_lets o join public.buildings b on b.id = o.building_id left join public.enterprises e on e.id = b.enterprise_id left join public.profiles p on p.id = b.owner_id join public.profiles t on t.id = o.tenant_id
    where o.ends_at > now() order by o.starts_at desc limit 500;
end $$;
-- Ends a let at once, for a name or use that breaks the rules. Coins do not move; the owner can give coins separately.
create function public.admin_end_let(p_building text, p_office text, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := private.require_admin(); v_reason text := btrim(coalesce(p_reason, '')); v_name text;
begin
  if char_length(v_reason) not between 3 and 200 then raise exception 'Give a reason of 3 to 200 characters' using errcode = '22023'; end if;
  update public.office_lets set ends_at = now() where building_id = p_building and office = p_office and ends_at > now() returning name into v_name; if not found then raise exception 'That office is not rented'; end if;
  perform private.note_admin(v, 'end_let', p_building || '/' || p_office, jsonb_build_object('name', v_name, 'reason', v_reason));
end $$;

revoke all on function public.admin_set_notice(text), public.admin_today(), public.admin_user_detail(uuid), public.admin_offices(), public.admin_end_let(text,text,text) from public, anon, authenticated;
grant execute on function public.admin_set_notice(text), public.admin_today(), public.admin_user_detail(uuid), public.admin_offices(), public.admin_end_let(text,text,text) to authenticated;

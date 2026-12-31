-- Welcome coins now wait for a verified Kenyan phone number, and each number can
-- receive the gift only once, even if the account is deleted and the number is reused.
-- Linking a Venus Work account no longer credits the wallet by itself.
-- Coins already granted stay where they are. This migration does not claw anything back.

drop trigger if exists welcome_coins on public.identity_links;
create or replace function private.welcome_coins() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Kept so a leftover trigger cannot grant coins. The gift is claimed separately.
  return new;
end $$;
revoke all on function private.welcome_coins() from public, anon, authenticated;

-- Kenyan mobile numbers only: +2547XXXXXXXX or +2541XXXXXXXX.
create function private.normalize_ke_phone(p text) returns text language plpgsql immutable set search_path = '' as $$
declare d text := regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g');
begin
  if d ~ '^254[17][0-9]{8}$' then return '+' || d; end if;
  if d ~ '^0[17][0-9]{8}$' then return '+254' || substr(d, 2); end if;
  if d ~ '^[17][0-9]{8}$' then return '+254' || d; end if;
  return null;
end $$;
revoke all on function private.normalize_ke_phone(text) from public, anon, authenticated;

-- One row per welcome gift. phone_e164 stays unique after the account is gone.
-- Existing gifts are recorded with a null phone so those players keep their coins
-- and cannot claim a second welcome gift later.
create table public.welcome_grants (
  id bigint generated always as identity primary key,
  phone_e164 text unique check (phone_e164 is null or phone_e164 ~ '^\+254[17][0-9]{8}$'),
  user_id uuid unique references public.profiles (id) on delete set null,
  venus_user_id uuid,
  legacy boolean not null default false,
  granted_at timestamptz not null default now(),
  check (legacy or phone_e164 is not null)
);
alter table public.welcome_grants enable row level security;
revoke all on public.welcome_grants from public, anon, authenticated;
grant select, insert, update on public.welcome_grants to service_role;

insert into public.welcome_grants (user_id, venus_user_id, legacy, granted_at)
select l.user_id, i.venus_user_id, true, l.created_at
from public.wallet_ledger l
left join public.identity_links i on i.user_id = l.user_id
where l.kind = 'grant' and l.reference = 'welcome' and l.idempotency_key = 'welcome:' || l.user_id
on conflict (user_id) do nothing;

-- Called only by the city Edge Functions after Venus Work reports a confirmed phone.
-- The unique phone and the ledger write happen in this one transaction.
create function public.claim_welcome_coins(p_user uuid, p_phone text, p_venus uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_phone text := private.normalize_ke_phone(p_phone);
  v_row public.welcome_grants;
begin
  if p_user is null then raise exception 'Missing player' using errcode = '22023'; end if;
  if v_phone is null then raise exception 'Use a Kenyan mobile number' using errcode = '22023'; end if;
  if private.is_unlimited(p_user) then return jsonb_build_object('status', 'owner'); end if;
  if not exists (select 1 from public.wallets where user_id = p_user) then raise exception 'Player not found' using errcode = '22023'; end if;

  perform 1 from public.wallets where user_id = p_user for update;

  -- Already received the gift: keep the coins, and remember the phone if it is still free.
  if exists (select 1 from public.wallet_ledger where idempotency_key = 'welcome:' || p_user)
     or exists (select 1 from public.welcome_grants where user_id = p_user) then
    update public.welcome_grants set phone_e164 = v_phone, venus_user_id = coalesce(p_venus, venus_user_id)
    where user_id = p_user and phone_e164 is null
      and not exists (select 1 from public.welcome_grants g where g.phone_e164 = v_phone);
    return jsonb_build_object('status', 'already');
  end if;

  select * into v_row from public.welcome_grants where phone_e164 = v_phone for update;
  if found then return jsonb_build_object('status', 'phone_used'); end if;

  begin
    insert into public.welcome_grants (phone_e164, user_id, venus_user_id) values (v_phone, p_user, p_venus);
  exception when unique_violation then
    if exists (select 1 from public.welcome_grants where user_id = p_user) then
      return jsonb_build_object('status', 'already');
    end if;
    return jsonb_build_object('status', 'phone_used');
  end;

  insert into public.wallet_ledger (user_id, amount, kind, reference, idempotency_key, note)
  values (p_user, 2000, 'grant', 'welcome', 'welcome:' || p_user, 'Welcome gift');
  return jsonb_build_object('status', 'granted');
end $$;

create function public.my_welcome() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'claimed', exists (select 1 from public.wallet_ledger where user_id = auth.uid() and idempotency_key = 'welcome:' || auth.uid())
      or exists (select 1 from public.welcome_grants where user_id = auth.uid()),
    'owner', private.is_unlimited(auth.uid()))
$$;

revoke all on function public.claim_welcome_coins(uuid, text, uuid), public.my_welcome() from public, anon, authenticated;
grant execute on function public.claim_welcome_coins(uuid, text, uuid) to service_role;
grant execute on function public.my_welcome() to authenticated;

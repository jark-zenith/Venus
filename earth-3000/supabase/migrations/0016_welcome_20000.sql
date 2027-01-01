-- The welcome gift is now 20,000 Venus Coins. Target project: Earth 3000 (tfymvstmvnchbmiyanzp) only. Needs 0013_welcome_phone.
-- The rules stay the same: one gift for each player and for each verified Kenyan number.
create or replace function public.claim_welcome_coins(p_user uuid, p_phone text, p_venus uuid default null) returns jsonb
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
  values (p_user, 20000, 'grant', 'welcome', 'welcome:' || p_user, 'Welcome gift');
  return jsonb_build_object('status', 'granted');
end $$;

-- Players who already had the 2,000 gift get the other 18,000, once. Running this again adds nothing, because the key is already used.
-- The balance changes as the ledger row goes in, so the check comes before the insert.
insert into public.wallet_ledger (user_id, amount, kind, reference, idempotency_key, note)
select l.user_id, 18000, 'grant', 'welcome-top-up', 'welcome-top-up:' || l.user_id, 'Welcome gift raised to 20,000'
from public.wallet_ledger l
where l.idempotency_key = 'welcome:' || l.user_id and l.amount = 2000 and not private.is_unlimited(l.user_id)
  and not exists (select 1 from public.wallet_ledger d where d.idempotency_key = 'welcome-top-up:' || l.user_id);

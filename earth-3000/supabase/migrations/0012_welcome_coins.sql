-- Every new player gets 2,000 Venus Coins, once. The gift is tied to the link with a verified Venus Work account, which only the
-- city-login function can create, so signing up again or with an unconfirmed email gives nothing.
create function private.welcome_coins() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if private.is_unlimited(new.user_id) then return new; end if;
  -- The balance changes as the ledger row goes in, so an earlier gift must be caught before the insert.
  perform 1 from public.wallets where user_id = new.user_id for update;
  if not exists (select 1 from public.wallet_ledger where idempotency_key = 'welcome:' || new.user_id) then
    insert into public.wallet_ledger (user_id, amount, kind, reference, idempotency_key, note) values (new.user_id, 2000, 'grant', 'welcome', 'welcome:' || new.user_id, 'Welcome gift');
  end if;
  return new;
end $$;
revoke all on function private.welcome_coins() from public, anon, authenticated;
create trigger welcome_coins after insert on public.identity_links for each row execute function private.welcome_coins();

-- Same rule as before; the message now says coins.
create or replace function private.apply_ledger() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.wallets set balance = balance + new.amount where user_id = new.user_id and balance + new.amount >= 0;
  if not found then raise exception 'Not enough Venus Coins' using errcode = 'P0001'; end if;
  return new;
end $$;

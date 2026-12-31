-- Deon Industries: headquarters and mobility hub for the Deon Cubs. Pruden Industries keeps the satellites.
insert into public.buildings (id, price_credits, status, public_name) values ('deon-industries', 500000, 'reserved', 'Deon Industries');
insert into public.travel_stops (id, name, x, z) values ('deon-industries', 'Deon Industries', 170, 1062);
create or replace function private.assert_name_allowed(p text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() and regexp_replace(lower(p), '[^a-z0-9]', '', 'g') ~ '(venushq|venuswork|venuscity|venustower|pruden|deoncub|deonindustries|teravex|artirnetworks|techhouse)' then
    raise exception 'That name is reserved for the city owner' using errcode = '42501';
  end if;
end $$;

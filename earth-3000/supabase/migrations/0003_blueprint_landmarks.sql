-- Landmarks rebuilt from the owner's blueprints. The first tower lives on as Artir Networks.
update public.buildings set public_name = 'Venus Tower' where id = 'venus-tower';
insert into public.buildings (id, price_credits, status, public_name) values ('artir-networks', 500000, 'reserved', 'Artir Networks');
update public.travel_stops set name = 'Venus Tower' where id = 'venus-tower';
update public.travel_stops set x = -60, z = 646 where id = 'teravex-labs';
update public.travel_stops set x = -500, z = -536 where id = 'pruden-industries';
insert into public.travel_stops (id, name, x, z) values ('artir-networks', 'Artir Networks', 240, -210);
update public.city_services set name = 'Venus Tower sky deck visit', description = 'See the whole island from the top of Venus Tower.' where id = 'sky-deck';
create or replace function private.assert_name_allowed(p text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() and regexp_replace(lower(p), '[^a-z0-9]', '', 'g') ~ '(venushq|venuswork|venuscity|venustower|pruden|deoncub|teravex|artirnetworks|techhouse)' then
    raise exception 'That name is reserved for the city owner' using errcode = '42501';
  end if;
end $$;

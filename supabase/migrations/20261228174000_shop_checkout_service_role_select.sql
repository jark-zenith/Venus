-- Allow the server-side Shop checkout client to read product rows.
-- This is a narrow service-role grant; browser roles and existing RLS policies are unchanged.
grant select on table public.shop_products to service_role;

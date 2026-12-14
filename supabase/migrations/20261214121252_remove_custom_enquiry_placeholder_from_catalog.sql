-- The quote form keeps 'other' as a request type; it is not a public catalog offering.
delete from public.service_catalog where service_key = 'other';

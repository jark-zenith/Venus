-- The public quote form only inserts new requests; anonymous SELECT remains disabled.
grant insert on table public.quote_requests to anon, authenticated;

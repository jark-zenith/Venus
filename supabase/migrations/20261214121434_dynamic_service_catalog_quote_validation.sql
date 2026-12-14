-- Keep quote-request service values synchronized with the admin-managed catalog.
alter table public.service_catalog
  add constraint service_catalog_service_key_check
  check (service_key ~ '^[a-z0-9-]{2,60}$' and service_key <> 'other');

alter table public.quote_requests
  drop constraint quote_requests_service_check;

alter table public.quote_requests
  add constraint quote_requests_service_key_check
  check (service ~ '^[a-z0-9-]{2,60}$');

create or replace function private.validate_quote_request_service()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.service = 'other' then
    return new;
  end if;

  if not exists (
    select 1
    from public.service_catalog
    where service_key = new.service
      and is_active = true
  ) then
    raise exception using
      errcode = '23514',
      message = 'The selected service is not currently available.';
  end if;

  return new;
end;
$$;

drop trigger if exists quote_requests_validate_service on public.quote_requests;
create trigger quote_requests_validate_service
before insert or update of service on public.quote_requests
for each row execute function private.validate_quote_request_service();

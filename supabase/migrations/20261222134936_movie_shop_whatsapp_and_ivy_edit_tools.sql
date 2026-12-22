-- Capture a buyer's WhatsApp number with Movie Shop order details.
-- Nullable for historical orders; the checkout Edge Function requires it for new requests.
alter table public.movie_shop_orders
  add column if not exists customer_whatsapp text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'movie_shop_orders_customer_whatsapp_e164_check'
      and conrelid = 'public.movie_shop_orders'::regclass
  ) then
    alter table public.movie_shop_orders
      add constraint movie_shop_orders_customer_whatsapp_e164_check
      check (customer_whatsapp is null or customer_whatsapp ~ '^[+][1-9][0-9]{7,14}$');
  end if;
end $$;

comment on column public.movie_shop_orders.customer_whatsapp is
  'Customer WhatsApp contact in E.164 format. Used only for order-related communication.';

-- Extend Ivy's server-only approval queue with narrowly scoped editing actions.
alter table public.ivy_action_requests
  drop constraint if exists ivy_action_requests_action_type_check;

alter table public.ivy_action_requests
  add constraint ivy_action_requests_action_type_check
  check (action_type in (
    'update_team_application',
    'update_career_application',
    'update_quote_request',
    'update_visitor_message',
    'update_job_status',
    'update_contract_status',
    'update_account_status',
    'update_movie_product',
    'update_service_catalog',
    'update_movie_order_fulfillment'
  ));

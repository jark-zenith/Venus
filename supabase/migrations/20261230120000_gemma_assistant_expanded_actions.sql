begin;

alter table public.ivy_action_requests
  drop constraint if exists ivy_action_requests_action_type_check;

alter table public.ivy_action_requests
  add constraint ivy_action_requests_action_type_check
  check (action_type = any (array[
    'update_team_application',
    'update_career_application',
    'update_quote_request',
    'update_visitor_message',
    'update_job_status',
    'update_contract_status',
    'update_account_status',
    'update_movie_product',
    'update_service_catalog',
    'update_movie_order_fulfillment',
    'update_customer_order',
    'update_shop_product',
    'update_shop_order_fulfillment',
    'update_shop_product_enquiry',
    'update_movie_shop_enquiry',
    'update_project',
    'update_project_task',
    'update_workspace_settings',
    'update_showcase_item',
    'end_host_meeting'
  ]::text[]));

comment on table public.ivy_action_requests is
  'Owner-only approval queue shared by the legacy Ivy endpoint and the Gemma Venus admin assistant.';

commit;

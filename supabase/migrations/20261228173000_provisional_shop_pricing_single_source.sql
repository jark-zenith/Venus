-- Provisional Venus Shop pricing: one recorded Kenyan retail reference plus 5%.
-- Delivery remains separate. Products without a source remain quote-only.
begin;

create or replace function public.admin_save_shop_product(p_product jsonb, p_sources jsonb)
returns jsonb language plpgsql security invoker set search_path to ''
as $function$
declare
  v_id uuid;
  v_slug text := lower(btrim(coalesce(p_product ->> 'slug', '')));
  v_title text := btrim(coalesce(p_product ->> 'title', ''));
  v_category text := btrim(coalesce(p_product ->> 'category', ''));
  v_source jsonb;
  v_source_count integer := 0;
  v_average numeric;
  v_venus_price integer;
begin
  if (select auth.uid()) is null or not (select private.is_admin()) then
    raise exception 'Administrator access is required.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_product) <> 'object' or jsonb_typeof(p_sources) <> 'array' then
    raise exception 'Invalid product data.' using errcode = '22023';
  end if;
  if v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' or char_length(v_slug) > 100 then
    raise exception 'Use a lowercase product slug with letters, numbers and hyphens.' using errcode = '22023';
  end if;
  if char_length(v_title) not between 2 and 160 or char_length(v_category) not between 2 and 80 then
    raise exception 'Enter a product title and category.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_sources) > 5 then
    raise exception 'A product can use up to five comparison sources.' using errcode = '22023';
  end if;

  insert into public.shop_products (slug,title,category,brand,model,description,specifications,condition,image_url,availability_note,warranty_note,is_published,sort_order,venus_price_kes,price_checked_at,updated_at)
  values (
    v_slug,v_title,v_category,
    nullif(btrim(coalesce(p_product ->> 'brand','')),''),
    nullif(btrim(coalesce(p_product ->> 'model','')),''),
    coalesce(p_product ->> 'description',''),
    coalesce(array(select jsonb_array_elements_text(p_product -> 'specifications')),'{}'::text[]),
    coalesce(nullif(p_product ->> 'condition',''),'confirm'),
    nullif(p_product ->> 'image_url',''),
    coalesce(nullif(p_product ->> 'availability_note',''),'Availability is confirmed with the supplier before dispatch.'),
    nullif(p_product ->> 'warranty_note',''),
    coalesce((p_product ->> 'is_published')::boolean,true),
    coalesce((p_product ->> 'sort_order')::integer,0),
    null,null,now()
  )
  on conflict (slug) do update set
    title=excluded.title,category=excluded.category,brand=excluded.brand,model=excluded.model,
    description=excluded.description,specifications=excluded.specifications,condition=excluded.condition,
    image_url=excluded.image_url,availability_note=excluded.availability_note,warranty_note=excluded.warranty_note,
    is_published=excluded.is_published,sort_order=excluded.sort_order,venus_price_kes=null,price_checked_at=null,updated_at=now()
  returning id into v_id;

  delete from public.shop_product_price_sources where product_id=v_id;
  for v_source in select value from jsonb_array_elements(p_sources) loop
    if char_length(btrim(coalesce(v_source ->> 'retailer_name',''))) < 2
      or char_length(btrim(coalesce(v_source ->> 'retailer_name',''))) > 100
      or coalesce((v_source ->> 'price_kes')::integer,0) <= 0
      or coalesce(v_source ->> 'source_url','') !~ '^https://'
    then
      raise exception 'Each comparison source needs a retailer, positive KES price and HTTPS source link.' using errcode = '22023';
    end if;
    insert into public.shop_product_price_sources (product_id,retailer_name,price_kes,source_url,checked_at)
    values (v_id,btrim(v_source ->> 'retailer_name'),(v_source ->> 'price_kes')::integer,btrim(v_source ->> 'source_url'),coalesce(nullif(v_source ->> 'checked_at','')::timestamptz,now()));
    v_source_count := v_source_count + 1;
  end loop;

  if v_source_count >= 1 then
    select avg(price_kes)::numeric into v_average
    from public.shop_product_price_sources where product_id=v_id;
    v_venus_price := ceil(v_average * 1.05)::integer;
    update public.shop_products
    set venus_price_kes=v_venus_price,
        price_checked_at=(select max(checked_at) from public.shop_product_price_sources where product_id=v_id),
        updated_at=now()
    where id=v_id;
  else
    v_average := null;
    v_venus_price := null;
  end if;

  return jsonb_build_object(
    'product_id',v_id,
    'source_count',v_source_count,
    'market_average_kes',v_average,
    'venus_price_kes',v_venus_price,
    'pricing_status',case when v_source_count >= 1 then 'provisional_single_or_multi_source' else 'quotation_required' end,
    'markup_percent',5,
    'delivery_policy','quoted_separately'
  );
end;
$function$;

-- Publish provisional prices only for products with an existing recorded source.
-- Keep the source's checked_at timestamp; do not imply it was freshly researched today.
update public.shop_products p
set venus_price_kes = ceil(s.market_price_kes * 1.05)::integer,
    price_checked_at = s.checked_at,
    availability_note = 'Provisional price based on one Kenyan retail reference plus 5% Venus upkeep. Stock and condition are confirmed before dispatch; delivery is quoted separately.',
    updated_at = now()
from (
  select distinct on (product_id) product_id, price_kes as market_price_kes, checked_at
  from public.shop_product_price_sources
  order by product_id, checked_at desc, created_at desc
) s
where p.id = s.product_id
  and p.is_published = true;

update public.shop_products p
set venus_price_kes = null,
    price_checked_at = null,
    updated_at = now()
where p.is_published = true
  and not exists (select 1 from public.shop_product_price_sources s where s.product_id = p.id);

commit;
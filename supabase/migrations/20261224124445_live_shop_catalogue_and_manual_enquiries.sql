-- Venus Shop live electronics catalogue and manual customer enquiry workflows.
-- Products publish immediately; a selling price is shown only after three comparable
-- Kenyan retail sources are recorded. The Venus price is their average plus 5%.
begin;

create table if not exists public.shop_products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) <= 100),
  title text not null check (char_length(btrim(title)) between 2 and 160),
  category text not null check (char_length(btrim(category)) between 2 and 80),
  brand text check (brand is null or char_length(btrim(brand)) <= 80),
  model text check (model is null or char_length(btrim(model)) <= 120),
  description text not null default '' check (char_length(description) <= 1200),
  specifications text[] not null default '{}',
  condition text not null default 'confirm' check (condition in ('new','refurbished','used','confirm')),
  image_url text check (image_url is null or image_url ~ '^https://'),
  venus_price_kes integer check (venus_price_kes is null or venus_price_kes > 0),
  price_checked_at timestamptz,
  availability_note text not null default 'Availability is confirmed with the supplier after you request a quotation.' check (char_length(availability_note) <= 300),
  warranty_note text check (warranty_note is null or char_length(warranty_note) <= 300),
  is_published boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists shop_products_published_order_idx on public.shop_products (is_published, sort_order, created_at desc);

create table if not exists public.shop_product_price_sources (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.shop_products(id) on delete cascade,
  retailer_name text not null check (char_length(btrim(retailer_name)) between 2 and 100),
  price_kes integer not null check (price_kes > 0),
  source_url text not null check (source_url ~ '^https://'),
  checked_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (product_id, retailer_name)
);
create index if not exists shop_product_price_sources_product_idx on public.shop_product_price_sources (product_id, checked_at desc);

create table if not exists public.shop_product_enquiries (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.shop_products(id) on delete restrict,
  product_title text not null check (char_length(btrim(product_title)) between 2 and 160),
  user_id uuid references auth.users(id) on delete set null,
  customer_name text not null check (char_length(btrim(customer_name)) between 2 and 120),
  customer_email text not null check (char_length(customer_email) between 5 and 254 and position('@' in customer_email) > 1),
  customer_phone text not null check (char_length(customer_phone) between 8 and 24),
  delivery_location text check (delivery_location is null or char_length(delivery_location) <= 160),
  message text check (message is null or char_length(message) <= 1200),
  status text not null default 'new' check (status in ('new','contacted','quoted','closed','lost')),
  admin_notes text check (admin_notes is null or char_length(admin_notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists shop_product_enquiries_created_idx on public.shop_product_enquiries (created_at desc);
create index if not exists shop_product_enquiries_status_idx on public.shop_product_enquiries (status, created_at desc);

create table if not exists public.movie_shop_enquiries (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.movie_shop_products(id) on delete restrict,
  product_title text not null check (char_length(btrim(product_title)) between 2 and 200),
  product_type text not null check (product_type in ('movie','season')),
  user_id uuid references auth.users(id) on delete set null,
  customer_name text not null check (char_length(btrim(customer_name)) between 2 and 120),
  customer_email text not null check (char_length(customer_email) between 5 and 254 and position('@' in customer_email) > 1),
  customer_phone text not null check (char_length(customer_phone) between 8 and 24),
  message text check (message is null or char_length(message) <= 1200),
  status text not null default 'new' check (status in ('new','contacted','quoted','closed','lost')),
  admin_notes text check (admin_notes is null or char_length(admin_notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists movie_shop_enquiries_created_idx on public.movie_shop_enquiries (created_at desc);
create index if not exists movie_shop_enquiries_status_idx on public.movie_shop_enquiries (status, created_at desc);

alter table public.shop_products enable row level security;
alter table public.shop_product_price_sources enable row level security;
alter table public.shop_product_enquiries enable row level security;
alter table public.movie_shop_enquiries enable row level security;

drop policy if exists "Public read published shop products" on public.shop_products;
create policy "Public read published shop products" on public.shop_products for select to anon, authenticated using (is_published = true);
drop policy if exists "Admins manage shop products" on public.shop_products;
create policy "Admins manage shop products" on public.shop_products for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
drop policy if exists "Admins manage shop product price sources" on public.shop_product_price_sources;
create policy "Admins manage shop product price sources" on public.shop_product_price_sources for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

drop policy if exists "Public submit shop product enquiries" on public.shop_product_enquiries;
create policy "Public submit shop product enquiries" on public.shop_product_enquiries for insert to anon, authenticated with check (
  status = 'new' and admin_notes is null and (user_id is null or user_id = (select auth.uid()))
  and exists (select 1 from public.shop_products p where p.id = product_id and p.is_published = true)
);
drop policy if exists "Admins read shop product enquiries" on public.shop_product_enquiries;
create policy "Admins read shop product enquiries" on public.shop_product_enquiries for select to authenticated using ((select private.is_admin()));
drop policy if exists "Admins update shop product enquiries" on public.shop_product_enquiries;
create policy "Admins update shop product enquiries" on public.shop_product_enquiries for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

drop policy if exists "Public submit movie shop enquiries" on public.movie_shop_enquiries;
create policy "Public submit movie shop enquiries" on public.movie_shop_enquiries for insert to anon, authenticated with check (
  status = 'new' and admin_notes is null and (user_id is null or user_id = (select auth.uid()))
  and exists (select 1 from public.movie_shop_products p where p.id = product_id and p.is_published = true)
);
drop policy if exists "Admins read movie shop enquiries" on public.movie_shop_enquiries;
create policy "Admins read movie shop enquiries" on public.movie_shop_enquiries for select to authenticated using ((select private.is_admin()));
drop policy if exists "Admins update movie shop enquiries" on public.movie_shop_enquiries;
create policy "Admins update movie shop enquiries" on public.movie_shop_enquiries for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

revoke all on table public.shop_products from anon, authenticated, service_role;
revoke all on table public.shop_product_price_sources from anon, authenticated, service_role;
revoke all on table public.shop_product_enquiries from anon, authenticated, service_role;
revoke all on table public.movie_shop_enquiries from anon, authenticated, service_role;

grant select on public.shop_products to anon, authenticated;
grant select, insert, update, delete on public.shop_products to authenticated;
grant select, insert, update, delete on public.shop_product_price_sources to authenticated;
grant insert on public.shop_product_enquiries to anon, authenticated;
grant select, update on public.shop_product_enquiries to authenticated;
grant insert on public.movie_shop_enquiries to anon, authenticated;
grant select, update on public.movie_shop_enquiries to authenticated;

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
  if (select auth.uid()) is null or not (select private.is_admin()) then raise exception 'Administrator access is required.' using errcode = '42501'; end if;
  if jsonb_typeof(p_product) <> 'object' or jsonb_typeof(p_sources) <> 'array' then raise exception 'Invalid product data.' using errcode = '22023'; end if;
  if v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' or char_length(v_slug) > 100 then raise exception 'Use a lowercase product slug with letters, numbers and hyphens.' using errcode = '22023'; end if;
  if char_length(v_title) not between 2 and 160 or char_length(v_category) not between 2 and 80 then raise exception 'Enter a product title and category.' using errcode = '22023'; end if;
  if jsonb_array_length(p_sources) > 5 then raise exception 'A product can use up to five comparison sources.' using errcode = '22023'; end if;

  insert into public.shop_products (slug,title,category,brand,model,description,specifications,condition,image_url,availability_note,warranty_note,is_published,sort_order,venus_price_kes,price_checked_at,updated_at)
  values (
    v_slug,v_title,v_category,
    nullif(btrim(coalesce(p_product ->> 'brand','')),''),
    nullif(btrim(coalesce(p_product ->> 'model','')),''),
    coalesce(p_product ->> 'description',''),
    coalesce(array(select jsonb_array_elements_text(p_product -> 'specifications')),'{}'::text[]),
    coalesce(nullif(p_product ->> 'condition',''),'confirm'),
    nullif(p_product ->> 'image_url',''),
    coalesce(nullif(p_product ->> 'availability_note',''),'Availability is confirmed with the supplier after you request a quotation.'),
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
    then raise exception 'Each comparison source needs a retailer, positive KES price and HTTPS source link.' using errcode = '22023'; end if;
    insert into public.shop_product_price_sources (product_id,retailer_name,price_kes,source_url,checked_at)
    values (v_id,btrim(v_source ->> 'retailer_name'),(v_source ->> 'price_kes')::integer,btrim(v_source ->> 'source_url'),coalesce(nullif(v_source ->> 'checked_at','')::timestamptz,now()));
    v_source_count := v_source_count + 1;
  end loop;

  if v_source_count >= 3 then
    select avg(price_kes)::numeric into v_average from public.shop_product_price_sources where product_id=v_id;
    v_venus_price := (round((v_average * 1.05) / 50) * 50)::integer;
    update public.shop_products set venus_price_kes=v_venus_price,price_checked_at=now(),updated_at=now() where id=v_id;
  else
    v_average := null; v_venus_price := null;
  end if;
  return jsonb_build_object('product_id',v_id,'source_count',v_source_count,'market_average_kes',v_average,'venus_price_kes',v_venus_price,'delivery_policy','quoted_separately');
end;
$function$;
revoke all on function public.admin_save_shop_product(jsonb,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.admin_save_shop_product(jsonb,jsonb) to authenticated;

insert into public.shop_products (slug,title,category,brand,model,description,specifications,condition,availability_note,sort_order,is_published)
values
('samsung-galaxy-a16-4g-128gb','Samsung Galaxy A16 4G 128GB','Phones','Samsung','Galaxy A16 4G','Android smartphone for everyday communication, apps and media.',ARRAY['4GB RAM','128GB storage','4G LTE']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',10,true),
('xiaomi-redmi-note-14-256gb','Xiaomi Redmi Note 14 256GB','Phones','Xiaomi','Redmi Note 14','Large-screen Android phone for daily productivity, photography and entertainment.',ARRAY['8GB RAM','256GB storage']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',20,true),
('tecno-spark-30-128gb','Tecno Spark 30 128GB','Phones','Tecno','Spark 30','Budget-friendly Android smartphone for everyday use.',ARRAY['8GB RAM','128GB storage']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',30,true),
('samsung-galaxy-a15-128gb','Samsung Galaxy A15 128GB','Phones','Samsung','Galaxy A15','Android smartphone with a large display and expandable everyday storage.',ARRAY['6GB RAM','128GB storage','6.5-inch display']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',40,true),
('infinix-hot-40i-128gb','Infinix Hot 40i 128GB','Phones','Infinix','Hot 40i','Entry-level Android phone for communication and everyday apps.',ARRAY['4GB RAM','128GB storage']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',50,true),
('apple-iphone-15-128gb','Apple iPhone 15 128GB','Phones','Apple','iPhone 15','Apple smartphone with a dual-camera system and USB-C connectivity.',ARRAY['128GB storage','USB-C','Dual-camera system']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',60,true),
('tecno-t301-dual-sim','Tecno T301 Dual SIM','Phones','Tecno','T301','Compact feature phone for calls, texts and basic mobile use.',ARRAY['Dual SIM','Feature phone']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',70,true),
('hp-250-g9-core-i5','HP 250 G9 Core i5 Laptop','Laptops','HP','250 G9','Business laptop for office work, study and everyday productivity.',ARRAY['Intel Core i5','8GB RAM','512GB SSD','15.6-inch display']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',80,true),
('hp-250-g10-core-i5','HP 250 G10 Core i5 Laptop','Laptops','HP','250 G10','Business laptop with a modern Core i5 configuration.',ARRAY['Intel Core i5','8GB RAM','512GB SSD','15.6-inch display']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',90,true),
('lenovo-thinkpad-t490s','Lenovo ThinkPad T490s','Laptops','Lenovo','ThinkPad T490s','Portable business laptop for office work and study.',ARRAY['Intel Core i5','8GB RAM','256GB SSD']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',100,true),
('dell-latitude-5420-i7','Dell Latitude 5420 Core i7 Laptop','Laptops','Dell','Latitude 5420','Business laptop with an 11th-generation Core i7 configuration.',ARRAY['Intel Core i7 11th Gen','16GB RAM','512GB SSD','14-inch display']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',110,true),
('hp-probook-440-g8','HP ProBook 440 G8 Laptop','Laptops','HP','ProBook 440 G8','Compact business laptop for professional and study workflows.',ARRAY['Intel Core processor','14-inch display']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',120,true),
('dell-optiplex-7070-desktop','Dell OptiPlex 7070 Desktop PC','Desktop PCs','Dell','OptiPlex 7070','Business desktop for office work and workstation setups.',ARRAY['Intel Core processor','Desktop tower']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',130,true),
('hp-prodesk-400-g7-desktop','HP ProDesk 400 G7 Core i5 Desktop','Desktop PCs','HP','ProDesk 400 G7','Business desktop for office and home productivity.',ARRAY['Intel Core i5 10th Gen','8GB RAM','256GB SSD']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',140,true),
('lenovo-ideacentre-aio-24','Lenovo IdeaCentre AIO 24 Core i5','Desktop PCs','Lenovo','IdeaCentre AIO 24','All-in-one desktop with a space-saving integrated display.',ARRAY['Intel Core i5','24-inch display']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',150,true),
('samsung-galaxy-tab-a9-64gb','Samsung Galaxy Tab A9 64GB','Tablets','Samsung','Galaxy Tab A9','Compact Android tablet for reading, learning and everyday media.',ARRAY['64GB storage','8.7-inch display']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',160,true),
('huawei-matepad-115-128gb','Huawei MatePad 11.5 128GB','Tablets','Huawei','MatePad 11.5','Large-screen tablet for productivity, reading and entertainment.',ARRAY['128GB storage','11.5-inch display']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',170,true),
('dell-24-inch-fhd-monitor','Dell 24-inch Full HD IPS Monitor','Monitors','Dell','24-inch FHD IPS','Full HD monitor for office and home workstations.',ARRAY['24-inch display','Full HD','IPS panel']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',180,true),
('samsung-27-inch-curved-monitor','Samsung 27-inch Curved Monitor 75Hz','Monitors','Samsung','27-inch Curved 75Hz','Curved monitor for desktop productivity and entertainment.',ARRAY['27-inch display','75Hz refresh rate','Curved panel']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',190,true),
('hp-laserjet-m111w','HP LaserJet M111w Wireless Printer','Printers & Office','HP','LaserJet M111w','Compact monochrome laser printer for home and small-office documents.',ARRAY['Monochrome laser','Wireless printing']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',200,true),
('epson-ecotank-l3250','Epson EcoTank L3250 Printer','Printers & Office','Epson','EcoTank L3250','Refillable ink-tank printer for home and office printing.',ARRAY['Print, scan and copy','Wi-Fi']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',210,true),
('epson-003-ink-set','Epson 003 Ink Bottle Set','Printers & Office','Epson','003 Ink Set','Four-colour ink bottle set for compatible Epson EcoTank printers.',ARRAY['Black, cyan, magenta and yellow']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',220,true),
('tp-link-archer-c6-router','TP-Link Archer C6 AC1200 Router','Networking','TP-Link','Archer C6','Dual-band Wi-Fi router for home and small-office networks.',ARRAY['AC1200 Wi-Fi','Dual band','Gigabit Ethernet']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',230,true),
('tp-link-8-port-gigabit-switch','TP-Link 8-Port Gigabit Switch','Networking','TP-Link','8-Port Gigabit Switch','Compact wired network switch for offices and home networks.',ARRAY['8 Gigabit Ethernet ports']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',240,true),
('logitech-m185-wireless-mouse','Logitech M185 Wireless Mouse','Computer Accessories','Logitech','M185','Compact wireless mouse for laptops and desktop computers.',ARRAY['2.4GHz wireless','USB receiver']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',250,true),
('logitech-mk270-keyboard-mouse','Logitech MK270 Wireless Keyboard and Mouse','Computer Accessories','Logitech','MK270','Wireless keyboard and mouse combo for desktop productivity.',ARRAY['Wireless keyboard','Wireless mouse','USB receiver']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',260,true),
('sandisk-256gb-microsd','SanDisk 256GB microSD Card','Storage','SanDisk','256GB microSD','Removable storage for compatible phones, cameras and tablets.',ARRAY['256GB capacity','microSD']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',270,true),
('seagate-1tb-portable-hdd','Seagate 1TB Portable External Hard Drive','Storage','Seagate','1TB Portable HDD','Portable external storage for backups and file transfer.',ARRAY['1TB capacity','USB connectivity']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',280,true),
('samsung-870-evo-1tb-ssd','Samsung 870 EVO 1TB SATA SSD','Storage','Samsung','870 EVO','Internal SATA solid-state drive for compatible desktops and laptops.',ARRAY['1TB capacity','2.5-inch SATA SSD']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',290,true),
('oraimo-traveler-20000mah','Oraimo Traveler 20000mAh Power Bank','Power & Charging','Oraimo','Traveler 20000mAh','Portable power bank for charging compatible devices on the move.',ARRAY['20000mAh rated capacity']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',300,true),
('oraimo-freepods-4','Oraimo FreePods 4 Wireless Earbuds','Audio','Oraimo','FreePods 4','Wireless earbuds for calls, music and everyday listening.',ARRAY['True wireless earbuds']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',310,true),
('sony-wh-ch520-headphones','Sony WH-CH520 Wireless Headphones','Audio','Sony','WH-CH520','Wireless on-ear headphones for work, calls and music.',ARRAY['Bluetooth wireless','On-ear headphones']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',320,true),
('jbl-flip-6-speaker','JBL Flip 6 Portable Bluetooth Speaker','Audio','JBL','Flip 6','Portable Bluetooth speaker for home and outdoor listening.',ARRAY['Portable Bluetooth speaker','Water-resistant design']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',330,true),
('gaming-headset-rgb','Gaming Headset with RGB Lighting','Audio','Generic','RGB Gaming Headset','Gaming headset with microphone for compatible devices.',ARRAY['Built-in microphone','RGB lighting']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',340,true),
('sony-home-theatre-51','Sony 5.1ch Home Theatre Soundbar','Audio','Sony','5.1ch Home Theatre','Home entertainment audio system for compatible televisions.',ARRAY['5.1-channel audio']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',350,true),
('hisense-43-inch-smart-tv','Hisense 43-inch Smart Full HD TV','TVs & Home Entertainment','Hisense','43-inch Smart Full HD','Smart television for home and office entertainment.',ARRAY['43-inch display','Full HD','Smart TV']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',360,true),
('samsung-55-inch-crystal-uhd-tv','Samsung 55-inch Crystal UHD 4K Smart TV','TVs & Home Entertainment','Samsung','55-inch Crystal UHD','Large-screen 4K smart television for home entertainment.',ARRAY['55-inch display','4K UHD','Smart TV']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',370,true),
('sony-32-inch-hd-tv','Sony 32-inch HD LED TV','TVs & Home Entertainment','Sony','32-inch HD LED','Compact television for bedrooms, offices and small spaces.',ARRAY['32-inch display','HD LED']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',380,true),
('ps5-slim-console','Sony PlayStation 5 Slim Console','Gaming','Sony','PlayStation 5 Slim','Current-generation gaming console.',ARRAY['PlayStation 5 Slim']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',390,true),
('ps5-dualsense-controller','PlayStation 5 DualSense Wireless Controller','Gaming','Sony','DualSense','Wireless controller for compatible PlayStation consoles.',ARRAY['Wireless controller','Haptic feedback']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',400,true),
('samsung-galaxy-watch-6-44mm','Samsung Galaxy Watch 6 44mm','Smart Watches','Samsung','Galaxy Watch 6 44mm','Smartwatch for compatible Android phones and fitness tracking.',ARRAY['44mm case']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',410,true),
('oraimo-watch-4-plus','Oraimo Watch 4 Plus','Smart Watches','Oraimo','Watch 4 Plus','Smartwatch for notifications and everyday activity tracking.',ARRAY['Smartwatch']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',420,true),
('xiaomi-smart-band-8','Xiaomi Smart Band 8','Smart Watches','Xiaomi','Smart Band 8','Lightweight activity band for everyday fitness tracking.',ARRAY['Fitness band']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',430,true),
('hikvision-wifi-smart-camera','Hikvision Wi-Fi Smart Home Camera','CCTV & Security','Hikvision','Wi-Fi Smart Camera','Wi-Fi camera for home and small-office monitoring.',ARRAY['Wi-Fi connectivity','Indoor camera']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',440,true),
('hikvision-4-camera-cctv-kit','Hikvision 4-Camera 1080p CCTV Kit','CCTV & Security','Hikvision','4-Camera 1080p Kit','Four-camera CCTV kit for small premises.',ARRAY['4 cameras','1080p recording']::text[],'confirm','Availability is confirmed with the supplier after you request a quotation.',450,true)
on conflict (slug) do nothing;

-- Single-retailer references are internal comparison starting points, not advertised prices.
insert into public.shop_product_price_sources (product_id,retailer_name,price_kes,source_url,checked_at)
select p.id,'Erimo Technologies',v.price_kes,'https://erimo.co.ke/index.php?r=shop',now()
from (values
('tp-link-archer-c6-router',5499),
('sony-wh-ch520-headphones',7499),
('logitech-mk270-keyboard-mouse',3799),
('hp-laserjet-m111w',21999),
('ps5-dualsense-controller',9999),
('sandisk-256gb-microsd',2999),
('samsung-galaxy-tab-a9-64gb',18999),
('hisense-43-inch-smart-tv',32999),
('dell-24-inch-fhd-monitor',17999),
('oraimo-traveler-20000mah',3299),
('epson-ecotank-l3250',27999),
('logitech-m185-wireless-mouse',1299),
('apple-iphone-15-128gb',119999),
('epson-003-ink-set',3499),
('xiaomi-smart-band-8',5499),
('samsung-55-inch-crystal-uhd-tv',74999),
('hp-250-g9-core-i5',64999),
('infinix-hot-40i-128gb',13499),
('hp-prodesk-400-g7-desktop',54999),
('gaming-headset-rgb',4499),
('jbl-flip-6-speaker',14999),
('samsung-27-inch-curved-monitor',24999),
('ps5-slim-console',79999),
('tp-link-8-port-gigabit-switch',3499),
('samsung-galaxy-watch-6-44mm',32999),
('hikvision-wifi-smart-camera',4999),
('tecno-t301-dual-sim',1599),
('dell-latitude-5420-i7',79999),
('oraimo-freepods-4',4299),
('lenovo-ideacentre-aio-24',89999),
('huawei-matepad-115-128gb',38999),
('seagate-1tb-portable-hdd',7499),
('samsung-870-evo-1tb-ssd',11999),
('hikvision-4-camera-cctv-kit',24999),
('oraimo-watch-4-plus',4999),
('samsung-galaxy-a15-128gb',21999),
('sony-32-inch-hd-tv',22999),
('sony-home-theatre-51',44999)
) as v(slug,price_kes)
join public.shop_products p on p.slug=v.slug
on conflict (product_id,retailer_name) do nothing;

commit;
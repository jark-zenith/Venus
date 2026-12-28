begin;

-- Venus has confirmed distribution rights for the current catalogue.
-- Rise of the Guardians remains the single isolated Paystack test listing.
update public.movie_shop_products
set
  synopsis = case slug
    when 'rise-of-the-guardians-2012' then 'When a rising darkness threatens the wonder and hopes of children, a team of legendary Guardians must unite to protect the world. An animated adventure about courage, friendship and belief.'
    when 'sonic-the-hedgehog-2020' then 'A fast-moving family adventure following Sonic as he discovers life on Earth and teams up with a small-town sheriff to stay one step ahead of a determined government scientist.'
    when 'sonic-the-hedgehog-2-2022' then 'Sonic is ready for bigger adventures, but a familiar enemy returns with a powerful new ally. With help from Tails, he races to protect a powerful emerald before it falls into the wrong hands.'
    when 'sonic-the-hedgehog-3-2024' then 'Sonic, Tails and Knuckles face their toughest challenge yet when a mysterious new rival with extraordinary abilities appears. The team must work together to protect the planet.'
    when 'spider-man-brand-new-day-2026' then 'A new chapter in Peter Parker’s story. This catalogue listing introduces the next stage of the Spider-Man film series; contact Venus for the current release and availability details.'
    when 'spider-man-far-from-home-2019' then 'Peter Parker hopes for a break during a school trip across Europe, but a new threat draws him back into action. With Nick Fury and a mysterious hero involved, Peter must decide whom to trust.'
    when 'spider-man-homecoming-2017' then 'Balancing school life with his responsibilities as Spider-Man is harder than Peter expected. With guidance from Tony Stark, he faces a dangerous new enemy while trying to prove he is ready for more.'
    when 'spider-man-no-way-home-2021' then 'After Peter Parker’s identity is exposed, he asks for help to restore his privacy. The consequences open the door to unexpected visitors and a threat that reaches across realities.'
    when 'the-adam-project-2022' then 'A time-travelling pilot unexpectedly teams up with his younger self and their late father. Together, they take on a mission that could change the future and their family’s story.'
    else synopsis
  end,
  is_published = true,
  rights_confirmed = true,
  is_test_only = (slug = 'rise-of-the-guardians-2012'),
  price_kes = 30
where slug in (
  'rise-of-the-guardians-2012',
  'sonic-the-hedgehog-2020',
  'sonic-the-hedgehog-2-2022',
  'sonic-the-hedgehog-3-2024',
  'spider-man-brand-new-day-2026',
  'spider-man-far-from-home-2019',
  'spider-man-homecoming-2017',
  'spider-man-no-way-home-2021',
  'the-adam-project-2022'
);

-- Keep ordinary test-only fixtures private while exposing only the designated
-- Rise of the Guardians listing for the authenticated Paystack test checkout.
drop policy if exists "Public read published non-test movie shop products" on public.movie_shop_products;
drop policy if exists "Public read published movie shop products" on public.movie_shop_products;
create policy "Public read published movie shop products"
  on public.movie_shop_products
  for select
  to anon, authenticated
  using (
    is_published = true
    and (is_test_only = false or slug = 'rise-of-the-guardians-2012')
  );

commit;

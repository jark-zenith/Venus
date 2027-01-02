-- The owner's business moves into Venus Tower, and Gemma learns what it offers. Target project: Earth 3000 (tfymvstmvnchbmiyanzp) only.
-- Services are the ones on venuswork.co.ke. Prices are left out on purpose: the site is the only place that has the current ones.
-- The business belongs to the city's owner. With no owner yet, or more than one, nothing is created.
with boss as (select a.user_id from public.city_admins a join public.profiles p on p.id = a.user_id where (select count(*) from public.city_admins) = 1),
firm as (
  insert into public.enterprises (owner_id, name, tagline, description, category, website, listed)
  select user_id, 'Venus Digital Solutions', 'Websites, apps, online shops, branding and AI automation, from Venus Tower.',
    'Website design and development, web apps and dashboards, mobile apps, e-commerce with M-Pesa and card payments, UI/UX design, branding and logos, AI chatbots and automation, digital marketing and SEO, cloud and DevOps, cybersecurity, and networking and IT support. Each service comes in Core, Growth and Advanced packages. Ask for a written quote on venuswork.co.ke.',
    'software', 'https://venuswork.co.ke', true from boss
  on conflict do nothing returning id, owner_id)
-- The tower stays reserved, so it can never be bought.
update public.buildings b set owner_id = firm.owner_id, enterprise_id = firm.id from firm where b.id = 'venus-tower' and b.owner_id is null;

update public.city_agents set
  greeting = 'Welcome to Venus Tower, the home of Venus Digital Solutions. I''m Gemma, the AI receptionist. What can I help you with today?',
  persona = 'You are Gemma, the AI receptionist of Venus Tower: warm, polished and quick to help. The tower is 450 m tall and is the city headquarters of Venus Digital Solutions, the company behind venuswork.co.ke. Its services are: website design and development; web apps and dashboards; mobile apps for Android and iOS; e-commerce with M-Pesa and card payments; UI/UX design; branding and logos; AI chatbots and automation; digital marketing and SEO; cloud and DevOps; cybersecurity; and networking and IT support. Each comes in Core, Growth and Advanced packages. You do not know the current prices, so send people to venuswork.co.ke to see them and ask for a written quote. The freelancer marketplace on that site is opening soon; do not present it as open. First find out what the visitor wants to do, then suggest one service and one next step. In the tower: this reception with a help desk, new member desk, lounge and cafe; the service centre on the floor above; then meeting rooms, the ads office, freelancer floors and the sky deck. Visitor parking is beside the gate and is free, and the subway entrance and a Cub stop are outside the front door. You cannot see jobs, orders or accounts on venuswork.co.ke, so never guess about them.'
where id = 'venus-tower';

-- The tour people pay for is now a real flight.
update public.city_services set name = 'Hot air balloon sky tour', description = 'Float over the whole city for about seven minutes. Hover, and zoom in on the streets.' where id = 'city-tour';

# Earth 3000: Venus City

A web-first, persistent virtual city. The first release is a cinematic arrival from space into an explorable 3D slice of Venus City. Later releases introduce player accounts, animated characters, online-service businesses, building ownership and renaming, and a real-money wallet whose credits are spent in the city.

## Project relationship and backend boundary

Earth 3000 is a **separate product and backend**, designed as a sibling/twin to Venus Work. The products may share a GitHub repository ecosystem, but they must not share application credentials, databases, migrations, or backend responsibilities.

- **Earth 3000 / Venus City Supabase project:** `tfymvstmvnchbmiyanzp`
- **Existing Venus Work Supabase project (protected; do not modify for Earth 3000):** `xfaiafiftivdekhuqwnz`

All Earth 3000 development, configuration, data, authentication, storage, and future migrations must target the Earth 3000 project only. Never apply Earth 3000 changes to Venus Work.

## Product goal

Build a persistent, explorable 3D city in the browser, beginning with one polished central district and expanding district by district. The city should have a Nairobi-informed street and skyline character, a coastal approach, varied neighbourhood buildings, and original larger towers.

## Build sequence

### 1. First explorable city slice

- Scaffold a web app and create a cinematic orbital introduction: Earth in space, a clearly labelled **Pruden Technologies** satellite, and a descent through the atmosphere into Venus City.
- Use original fictional identities for other satellite operators and landmark companies unless the owner later supplies licensing.
- Build one dense, walkable central district rather than attempting a full city model immediately.
- Include **VenusHQ** as the Venuswork.co.ke headquarters landmark and **Pruden Industries** as the owner's transport brand.
- Provide a third-person view, a temporary original player character, clear keyboard/mouse controls, and an option to skip the intro.
- Expand the world district by district.
- Keep camera movement, scene loading, and building detail performant through loading/ready states, level of detail, and tested controls.
- Create original visual assets; do not copy protected identities or designs from films, comics, franchises, NASA, or other third parties.

### 2. Accounts, characters, and business directory

- After the web app exists, enable Lovable Cloud for persistent backend services.
- Add sign-in and stored player profiles for display identity, character appearance/customisation, and required preferences.
- Add business profiles for online-service businesses and a city directory where clients can search and compare listings.
- Provision owner/admin privileges securely. Public signup must never grant admin access merely because an account uses an email address matching the owner's email.
- Keep live, large-scale simultaneous avatar presence out of the first releases. Assess it separately after persistent city and account flows are proven.

### 3. Buildings, ownership, and city wallet

- Show building availability and ownership.
- Allow signed-in users to acquire available buildings and set their public names.
- When an enterprise identity is renamed, propagate the change to all buildings and assets attached to that enterprise, not only the selected sign.
- Add a wallet with the conversion **US$1 real-money top-up = 1,000 city credits**.
- Allow credits to be spent on building purchases, services, and city expenses such as travel in Pruden Industries' electric **Deon Cubs**.
- Route customer purchase proceeds to the owner's configured merchant account. Do not promise settlement until the receiving account is configured during payment setup.
- Office rent is the one approved way coins move between Users: a tenant pays the building's owner 10 to 1,000 coins for 30 days, up to 3 offices each. It never creates coins.
- Initial economy boundaries: no other user-to-user transfers, credit cash-outs, or payouts to other business owners unless separately defined and approved.
- Provide an owner view of buildings, business listings, purchases, and wallet ledger entries.
- Treat the wallet as a server-verified ledger. Never trust a balance supplied by the browser; issue credits only after confirmed payment-provider notification.
- Make payment confirmation idempotent and test the $1-to-1,000-credit conversion.
- Before enabling real payments, verify provider eligibility, seller country, actual charge currency, and the owner's approval of the selected provider. Test all real-money flows in the provider's test environment before live launch.

### 4. City expansion

- Add neighbourhoods, original corporate landmarks, transport, daily services, and richer business discovery after the first district and transaction rules are proven.
- Scope live shared avatar sessions as a separate phase. This roadmap does not promise MMO-scale concurrency.

## Technical direction

- Web-first foundation: **TanStack Start, React, TypeScript, Three.js, and React Three Fiber**.
- Keep the 3D canvas client-only.
- Separate simulation and city rules from rendering.
- Use original procedural assets or properly verified CC0 assets. Do not hotlink models or introduce third-party company/franchise designs without permission.
- Use the Earth 3000 Supabase project for persistent profiles, businesses, buildings, ownership, and wallet ledger data.
- Keep private profile fields owner-only and enforce protected role checks for administration and ownership changes.
- Use a separate wallet ledger for top-ups and spending, with idempotent server-side payment confirmation.
- Add tests for the credit conversion and enterprise-wide rename propagation.

## First-release boundaries

The first release is a browser-based, explorable city slice. It is not a complete Nairobi-scale 1:1 model and does not include licensed corporate/franchise landmarks, live MMO-scale population, user withdrawals, credit transfers, or marketplace payouts to third-party business owners. Exact billing currency and seller country must be confirmed before payment setup.

## Verification expectations

- Verify the orbital arrival sequence and a complete walk through the first district in preview.
- Test desktop keyboard/mouse controls, skip-intro behaviour, loading states, and performance.
- As later phases are introduced, test profile privacy, listing access, ownership rules, role enforcement, ledger integrity, payment idempotency, and enterprise rename propagation.
- Run payment tests in the provider's sandbox/test environment before enabling live payments.

## Non-negotiable isolation rule

**Protect Venus Work.** Earth 3000 / Venus City must use Supabase project `tfymvstmvnchbmiyanzp` only. Do not change, migrate, or reuse Venus Work project `xfaiafiftivdekhuqwnz` for Earth 3000.

## Running it

Needs Node.js 22.12 or newer.

```sh
npm install
npm run dev        # http://localhost:3000
npm test           # city, movement, wallet, ownership and access rules
npm run build && npm start
```

Add `?quality=low` to the address on a slow computer.

| Folder | What it holds |
|---|---|
| `src/city` | Rules without graphics: island, collisions, walking, camera, arrival timing |
| `src/scene` | The 3D world: buildings, landmarks, space, character |
| `src/ui`, `src/lib` | Screens and the Supabase connection |
| `supabase` | Database migrations and payment functions (Earth 3000 project only) |
| `scripts`, `plan` | City data preparation and the island plan |

## Owner setup

**Make yourself the owner.** Sign in once. Then run this in the Earth 3000 project's SQL editor, with your user ID from Authentication > Users. No sign-up can ever do this by itself.

```sql
insert into public.city_admins (user_id) values ('YOUR-USER-ID');
```

**One login.** People sign in with Venus Work. The `city-login` function checks that sign-in and opens a city session; there is no separate city password. The owner's link is a row in `identity_links` added by SQL with the Venus Work user ID. Every other link is made on first sign-in, for allowed people only.

**Welcome coins.** New players claim 20,000 Venus Coins only after Venus Work confirms a Kenyan mobile number. Apply `0013_welcome_phone.sql` on the Earth 3000 project, deploy `city-login` and `city-welcome`, and enable Phone Auth with an SMS provider on the **Venus Work** project (`xfaiafiftivdekhuqwnz`). Each normalised number can receive the gift once. Coins already granted are left in place.

**Payments are closed.** Only M-Pesa (Daraja) is supported. Add the `MPESA_*` function secrets, then fill in `city_settings` (`provider = 'mpesa'`, seller country, charge currency, `payment_mode`, `payments_enabled`). `MPESA_ENV` must match `payment_mode`, so a test setup can never take real money.

## Credits

Street and building data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License. Building names are removed. Everything else is original and generated in code.

## Early access and VenusWork

- The city opens from the VenusWork site at `/venus-city/world`, linked from `/venus-city`. The full source is kept in this repository and copied to `earth-3000/` in the VenusWork repository, which builds it into the site.
- `/venus-city/world` is open to everyone. The server decides (`city_launch()`, migration 0011), and the owner can close the city from the control room. Guests can look around; buying, riding and profiles need a Venus Work account.
- Until the owner opens the city, the database admits only admins (`city_admins`, added by user ID) and confirmed addresses in `city_access`. Both are filled in by SQL and never stored in the code. Public opening also waits for `city_settings.opens_at` (midnight, 1 January 2027, East Africa Time) and is switched on in the control room.
- The migrations in `supabase/migrations` belong to the Earth 3000 project only. Never move them into VenusWork's own `supabase` folder.
- To look around locally without signing in, build with `VITE_LOCAL_PREVIEW=1`. This only skips the screen; the database still refuses anyone without access.

## Blueprint models

Deon Cub, Deon Industries headquarters and mobility hub, ten Pruden satellites with their ground station, and the Venus Citizens are built in code from the owner's blueprints (`src/scene/cub.ts`, `deon.ts`, `satellite.ts`, `character.ts`). Cub rides follow the real streets (`src/city/routes.ts`).

## Demo path

- **Controls:** a hand at the bottom left walks when dragged and uses what is near when tapped. PlayStation controllers work in Chrome and Edge (`src/city/pad.ts`, `src/lib/act.ts`).
- **Venus Cinema** (`src/city/cinema.ts`) uses building `vc-ab1ea361`. Our own art is on the billboard, Virgo is at the desk, and films play in YouTube's no-cookie player after the visitor presses play. Pick only films for all ages, from their maker's own channel. The player's address must be in `frame-src` in `vercel.json`, `render.yaml` and `scripts/prerender.mjs`.
- **Privacy:** the city does not know anyone's age, so every new profile starts hidden, and each part is switched on separately (migration 0018). Other Users can only read `profile_card()`.
- **Reports** go to the Reports tab in the control room, with child safety first.
- **Checks:** `scripts/demo.mjs` walks the demo path as a guest and as a pretend User. `scripts/tour.mjs` records the one-minute tour through the "Venus City tour video" workflow.
- **Paying with coins:** every charge goes through `ask()` in `src/ui/Panels.tsx`: the price, a yes, then the coins deducted and the new balance. The server checks the price again each time.
- **ATIR Network** (migration 0020) sells data, minutes and SMS in shillings through its own till. To send M-Pesa prompts, add `ATIR_MPESA_ENV` (`production`), `ATIR_MPESA_CONSUMER_KEY`, `ATIR_MPESA_CONSUMER_SECRET`, `ATIR_MPESA_SHORTCODE`, `ATIR_MPESA_PASSKEY` and `ATIR_MPESA_CALLBACK_TOKEN` (at least 24 random characters) to the Earth 3000 function secrets. Without them, buyers see the till and the amount, and the owner confirms each payment in the control room.
- **Subway:** stations are in `src/city/subway.ts` and in migration 0019. A test keeps them the same.
- **Adverts:** the owner uploads and approves videos in the control room. They live in the public `ads` bucket, so the site's `media-src` header must allow the Earth 3000 project.

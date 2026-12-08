# Venus

A freelancing platform connecting clients with skilled freelancers. The frontend is a React + TypeScript multi-page application built with Vite. Supabase remains the application backend (Auth, Postgres with RLS, Storage and Edge Functions), with Safaricom Daraja used for M-Pesa payments. Existing public URLs, page styling and legacy page behaviours are retained during the React migration.

## Run locally

Requirements: Node.js 22.12 or newer.

1. Run `npm install`.
2. Run `npm run dev` and open the local URL printed by Vite.
3. Run `npm run typecheck` to check TypeScript.
4. Run `npm run build` to build and prerender every existing Venus route into `dist/`.
5. Run `npm run preview` to inspect the production build locally.

Add your local development origin to Supabase Auth redirect URLs (see `docs/GOOGLE_AUTH.md`). The browser continues to use the existing public Supabase configuration in `assets/js/supabase-config.js`; never place service-role keys or payment secrets in frontend files.

## Make yourself an admin

After signing up, run in the Supabase SQL editor:

```sql
insert into public.admin_users (user_id) select id from auth.users where email = 'you@example.com';
```

## Deploy

Vercel builds the frontend with `npm run build` and serves the generated `dist/` directory. Other static hosts can deploy the same directory. The existing security headers, robots file, sitemap, assets, Supabase Edge Functions and database migrations remain part of the project.

Deploy Supabase functions with `supabase functions deploy` after setting secrets (see `docs/MPESA_DARAJA.md`).

## Digital Solutions, verification and quotes

- The Digital Solutions page is served at `/pages/digital-solutions.html` from its React source in `src/legacy-pages/` and submits quote requests to `quote_requests`.
- `verify.html` – freelancer verification (agreement, details and private ID upload). Admins review in `admin/` → Verifications.
- `assets/img/` – local background photos (see `docs/CREDITS.md`).

# Venus

A freelancing platform connecting clients with skilled freelancers. Static front end (no build step) + Supabase backend + M-Pesa (Safaricom Daraja) payments.

```
index.html                 Public site (hero, categories, talent, sign-up / log-in, Google, password reset)
admin/index.html           Admin dashboard (admins only; live data from Supabase)
assets/css, assets/js      Styles and scripts (site.js, admin.js, admin-data.js, supabase-config.js)
legal/                     Privacy, Terms, Cookies, Refunds & Disputes, Acceptable Use
supabase/migrations/       Database schema and RLS policies (applied in order)
supabase/functions/        Edge Functions: mpesa-stk-push, mpesa-callback, mpesa-query
docs/                      Architecture, Google sign-in, M-Pesa, launch checklist
_headers, vercel.json      Security headers (Netlify/Cloudflare Pages or Vercel)
```

## Run locally
```bash
python3 -m http.server 3000      # then open http://localhost:3000
```
Add `http://localhost:3000` to Supabase Auth redirect URLs (see `docs/GOOGLE_AUTH.md`).

## Make yourself an admin
After signing up, run in the Supabase SQL editor:
```sql
insert into public.admin_users (user_id) select id from auth.users where email = 'you@example.com';
```

## Deploy
Host the folder on Netlify, Cloudflare Pages or Vercel (headers are included). Deploy functions with `supabase functions deploy` after setting secrets (`docs/MPESA_DARAJA.md`).

## Digital Solutions, verification and quotes
- `pages/digital-solutions.html` – Venus Digital Solutions: services and quote request form (stored in `quote_requests`).
- `verify.html` – freelancer verification (agreement, details, ID upload). Admins review in `admin/` → Verifications.
- `assets/img/` – local background photos (see `docs/CREDITS.md`).

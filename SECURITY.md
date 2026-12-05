# Security policy

## Reporting a vulnerability
Email **[security email]** with steps to reproduce. Please do not open a public issue. We aim to acknowledge within 3 working days. Do not access other users' data, run denial-of-service tests, or test payment flows with real money.

## Controls in place
- **Row Level Security on every table.** Users can only read and write their own records. `anon` can only read open jobs.
- **Least-privilege grants.** Column-level `GRANT`s limit what each role can change (e.g. users cannot edit `account_type`, `status` fields owned by admins, or payments).
- **Admin access** is a separate `admin_users` table checked server-side by RLS (`private.is_admin()`); the admin UI check is cosmetic. Admin actions on contracts and account status are written to `audit_log`.
- **Payments** are created and updated only by Edge Functions using the service role. Amounts come from the database, callbacks need a secret token, are idempotent and verify the amount. Full phone numbers and PINs are never stored.
- **Secrets** (service role key, Daraja keys, callback token) live in Supabase secrets, never in the repo or browser. The browser only has the publishable key.
- **Web hardening:** Content-Security-Policy, HSTS, `nosniff`, referrer and permissions policies (`_headers`, `vercel.json`), SRI on the Supabase script, `noindex` on `/admin/`.
- **Consent log:** acceptance of Terms/Privacy is stored in `consents`.

## Known gaps / to do before launch
See `docs/LAUNCH_CHECKLIST.md` (leaked-password protection, MFA for admins, rate limits, backups, monitoring).

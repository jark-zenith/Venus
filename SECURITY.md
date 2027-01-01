# Security policy

## Reporting a vulnerability

Use the Venus [Contact page](https://venuswork.co.ke/pages/contact) to report a vulnerability privately. Please do not open a public issue. We aim to acknowledge within 3 working days. Do not access other users' data, run denial-of-service tests, or test payment flows with real money.

## Controls in place

- **Database access:** RLS is enabled across application tables. Anonymous access is limited to deliberately public resources such as active service catalogue rows and approved public form submissions. Private operational tables such as payment callbacks and Ivy action requests have no client-facing RLS policies and remain backend-only.
- **Least privilege:** column-level grants limit which fields a signed-in user can change. Clients cannot promote themselves to staff or change an established account type.
- **Admin authorization:** Venus owners are identified only by the explicit `admin_users` mapping. Owner and staff administrative access require Supabase Auth AAL2. Password, Google and passkey sessions start at AAL1; the admin gate then prompts for a verified authenticator code. Admin RPCs check authorization server-side; hiding a dashboard link is not the security boundary.
- **Privileged RPCs:** authenticated users cannot execute anonymous admin actions. Public-schema `SECURITY DEFINER` RPCs are callable by `authenticated` only where the client needs them, and enforce owner, staff-permission or caller-ownership checks inside the function. Supabase's generic SECURITY DEFINER linter warning is not, by itself, evidence of an authorization bypass; function bodies and grants must be reviewed together.
- **Payments:** payment records are created and updated by Edge Functions using the service role. Amounts come from the database, callbacks are authenticated and idempotent, M-Pesa success is confirmed with Daraja STK Query, and Paystack webhooks are HMAC-verified and re-checked through the Paystack API. Full phone numbers and PINs are never stored.
- **Secrets:** service-role keys, payment provider secrets and callback tokens belong in Supabase secrets, never in the browser or repository. The browser only receives the publishable key.
- **Web hardening:** CSP, HSTS, `nosniff`, frame protection, referrer and permissions policies are configured in `_headers`, `render.yaml` and `vercel.json`; the Supabase browser SDK is self-hosted from `/assets/js/vendor/supabase-js-2.120.0.js` with SRI.
- **AI discovery boundary:** WebMCP and `llms.txt` expose public company and service information only. The private team directory, customer records, payment data, admin operations and credentials are not exposed to AI-facing tools.
- **Crawler policy:** public service pages are available to search/retrieval crawlers; private routes are disallowed and several model-training crawlers are disallowed in `robots.txt`. Crawler directives are preferences, not access controls. Authentication, RLS and server-side authorization remain the real boundary.
- **Consent:** Terms, Privacy and the current Freelancer Agreement version are recorded in `consents`. Freelancer work remains blocked until the current agreement and identity-verification requirements are satisfied.

## Remaining security work

- Enable Supabase leaked-password protection. It is currently disabled.
- Configure CAPTCHA/bot protection for authentication and public forms. Supabase CAPTCHA is currently disabled.
- Review Cloudflare WAF, rate limiting and bot rules directly in the Cloudflare account; no Cloudflare management connection was available during this audit.
- Decide whether to make the GitHub source repository private. It is currently public; changing visibility is a separate owner decision.
- Review backup/restore and incident-response procedures.
- Apply the prepared owner-access/team-directory migration only after code and migration tests pass and the production database change is approved.

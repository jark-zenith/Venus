# Architecture

**Browser** (static pages) → **Supabase** (Auth, Postgres with RLS, Edge Functions) → **Safaricom Daraja**.

| Table | Purpose | Who can read | Who can write |
|---|---|---|---|
| `profiles` | name, account type | self, admin | self (names); account type via sign-up/RPC |
| `account_status` | verification, suspension | self, admin | admin |
| `jobs` | marketplace listings | anyone (open), owner, admin | client owner, admin |
| `proposals` | freelancer bids | bidder, job owner, admin | freelancer (create/withdraw), client (shortlist/reject) |
| `contracts` | agreed work | parties, admin | Edge Function (create), admin (status) |
| `payments` | M-Pesa transactions | payer, payee, admin | Edge Functions only |
| `mpesa_callbacks` | raw Daraja payloads | nobody via API | Edge Function only |
| `audit_log` | admin and payment trail | admin | triggers / Edge Functions |
| `consents` | Terms/Privacy acceptance | self | self |
| `admin_users` | admin list | own row | SQL only |

## Flows
- **Sign-up:** email/password or Google → trigger creates `profiles` (+ `account_status`) → consent recorded.
- **Hire:** client posts job → freelancer proposes → client accepts (contract creation is a server step, **to build**: an Edge Function or RPC that creates the contract from an accepted proposal).
- **Pay:** client → `mpesa-stk-push` → phone prompt → Safaricom → `mpesa-callback` → payment succeeded, contract active.

## Not built yet
Job posting UI, proposal UI, messaging, contract creation function, freelancer payouts (B2C), email notifications.

## Venus Digital Solutions and freelancer verification (added 6 Dec 2026)

| Table / bucket | Purpose | Who can read | Who can write |
|---|---|---|---|
| `quote_requests` | Quote requests from `pages/digital-solutions.html` | the requester (if signed in), admins | anyone can insert (validated, throttled per email and globally); admins update status/notes |
| `freelancer_applications` | Verification details (phone, county, experience, portfolio, ID path) | the applicant, admins | the applicant until verified |
| `storage: verification-docs` (private) | ID documents | owner folder, admins (signed URLs) | owner folder |
| `account_status.review_note` | Reason shown after a rejection | the user, admins | admins |

**Freelancer flow:** sign up as freelancer → `verify.html` (accept the Freelancer Agreement, submit details and ID) → admin reviews in *Admin → Verifications* → `verified`. Only verified freelancers who accepted the agreement can submit proposals (enforced by RLS). A banner reminds unverified freelancers.

**Client choice:** post a job for freelancers (opening soon) or request a quote from Venus Digital Solutions. Quotes appear in *Admin → Quote requests*.

**To build next:** email alert to you when a quote arrives (Database Webhook → Edge Function → email), CAPTCHA (Cloudflare Turnstile) on the quote form, job posting and proposal screens.

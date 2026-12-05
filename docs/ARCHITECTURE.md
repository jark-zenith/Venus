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

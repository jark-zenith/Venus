# Host Meeting — Supabase free-tier backend

This is the replacement backend for the former local-JSON / standalone WebSocket meeting server. The Venus site remains a static Render site; meeting APIs and realtime transport run on the existing Supabase project.

## Production status — 22 Dec 2026

The Host Meeting database migration and Edge Functions are now deployed to the
existing Venus Supabase project. Anonymous Auth is enabled for guest meeting
participants, and `VENUS_PUBLIC_URL` is set to
`https://venuswork.co.ke`. The existing Render default subdomain is disabled;
the verified `www` hostname redirects to the canonical `.co.ke` host.

The configured `PAYSTACK_SECRET_KEY` is a test key. Host Meeting rejects live
keys. A safe unsigned webhook probe returned `401 Invalid signature`, which
confirms a test key is present without exposing it. A real test-card payment
has not yet been completed, and the Paystack merchant's USD test eligibility
still needs confirmation.

**Paystack has one webhook URL per merchant integration.** The central
`paystack-webhook` function now routes Movie Shop, quotation and Host Meeting
references. Do not register the separate
`host-meeting-paystack-webhook` URL in the Paystack dashboard.

## Architecture

- **Postgres** — durable room, participant, chat, attendance, file metadata and payment-intent records.
- **Supabase Realtime** — private events, signals and presence topics per meeting.
  - Events are server-published only. Host actions, lobby admission, chat and lifecycle changes go through the Edge Function.
  - Signals and presence use participant-specific topics. RLS lets each participant publish only to their own topic, preventing a guest from impersonating another attendee.
  - Signals carries ephemeral WebRTC offer/answer/ICE data plus media, hand, reaction and presentation events.
  - Presence tracks connected participants and their media state.
- **Storage** — private host-meeting-files bucket. Uploads are limited to 25 MB and an allowlist of PDF/image MIME types. The Edge Function returns five-minute signed read URLs.
- **Edge Functions** — host-meeting validates the caller's Supabase Auth session, room password/host key, participant membership and host-only actions. Room creation atomically locks and consumes its payment intent in one Postgres transaction. The single `paystack-webhook` endpoint routes Host Meeting references (`VENUSHM-`) alongside Movie Shop and quotation references, verifies the signature and re-verifies the transaction with Paystack. The dedicated `host-meeting-paystack-webhook` function remains deployed for direct testing only; do not configure it as the merchant webhook URL.
- **PGlite + GitHub Actions** — migrations and RLS policies are exercised in an in-memory Postgres-compatible database. CI also type-checks both Edge Functions.

## Guest identity and authorization

The browser signs in with Supabase Anonymous Auth when no Venus account session exists. This gives each guest a real Auth UID so private Realtime policies can authorize that attendee without requiring an email/password account.

The migration modifies the existing private.handle_new_venus_user() trigger carefully:
- anonymous meeting users do not get incomplete client/freelancer profiles;
- Google OAuth onboarding continues to create an incomplete profile and use the existing complete_venus_oauth_profile() flow;
- ordinary Venus signups retain the existing required profile validation.

Room passwords and host keys are stored as salted PBKDF2-SHA-256 hashes. The host key is returned only once at room creation. Clients cannot directly insert or update room, participant, message, file-metadata or payment records.

## Payment flow

Existing meeting pricing is retained at **USD 5/hour**:
- prepaid meetings initialize Paystack before the room is created; the callback verifies the transaction against the stored amount, currency and reference;
- metered meetings create a pending billing record, calculate started minutes when the host ends the meeting, and return a Paystack checkout link to the host;
- the webhook independently verifies the transaction with Paystack before marking it paid;
- amount/currency/reference mismatches are moved to review_required, not treated as successful payments.

No mock-payment path is enabled. The UI remains blocked unless a valid Paystack test secret key is configured. Live keys are rejected by the Host Meeting functions.

## Required Supabase project settings

Before enabling the new backend in production:

1. **Anonymous Sign-ins are enabled** in the existing Supabase project. This is required for password-invited guests who do not have Venus accounts.
2. Set Edge Function secrets:
   - PAYSTACK_TEST_SECRET_KEY — the Paystack test secret key (`sk_test_...`) used by Host Meeting while testing. The function rejects live keys. Never put it in Vite/client environment variables.
   - PAYSTACK_SECRET_KEY — may also contain the same test key for compatibility with existing Venus payment functions.
   - VENUS_PUBLIC_URL — optional override for the approved public site origin.
   - TURN_URLS, TURN_USERNAME, TURN_CREDENTIAL — optional TURN service credentials. Without these, the browser uses STUN only; some restrictive NAT/firewall combinations may fail to establish media.
3. Configure the Paystack webhook URL after deploying the webhook function:
   https://xfaiafiftivdekhuqwnz.supabase.co/functions/v1/host-meeting-paystack-webhook
4. Verify the merchant's Paystack account is enabled to accept USD. The current product pricing is USD; do not silently convert to KES without an agreed FX source/rate.

## Admin management

Venus owners, and staff granted the **Virtual meetings** (`meetings.manage`) permission under *Team and access*, manage every room at **/admin/saas/meetings**:

- list meetings by status (live, scheduled, ended, expired) or search by code, title or host email;
- see who is in the room or waiting in the lobby, shared file metadata and Paystack payment records;
- end a meeting for everyone, or remove a guest. Both run through the `host-meeting` Edge Function (`admin-end`, `admin-remove`) so connected attendees are notified in real time, and both are written to `audit_log`.

Meeting passwords, host keys, chat content and file contents are never returned to the admin dashboard. The read functions are `admin_host_meetings` and `admin_host_meeting_detail` (migration `20261222090000_admin_virtual_meetings.sql`).

## Deployment safety

The production migration and required Edge Functions are deployed. GitHub Actions passed the full PGlite/RLS suite, Host Meeting tests, TypeScript/Deno checks and production build before merge. No paid Supabase branch or second project was created.

The production migration list still has older historical drift (documented in
`docs/DATABASE_MIGRATIONS.md`). Do not run `supabase db push` until those
legacy entries are reconciled with the supported Supabase CLI migration-repair
workflow. Future production changes still require owner approval.

## Known limitations

- TURN is optional and not currently configured. STUN-only WebRTC can be unreliable on some networks.\n- `PAYSTACK_WEBHOOK_SECRET` is not yet configured. The legacy signature fallback remains available, but the current Paystack signature format requires the matching test webhook secret.\n- A real test-card checkout has not yet been completed; USD eligibility must be confirmed in Paystack test mode.
- Realtime WebRTC is a peer mesh; the current room capacity remains small (the room UI currently caps the boardroom at eight participants).
- Meeting file cleanup/retention automation is not yet configured.
- Live Paystack transactions remain disabled; Host Meeting accepts test keys only until a separately approved go-live change. USD merchant eligibility must still be confirmed in the Paystack dashboard.

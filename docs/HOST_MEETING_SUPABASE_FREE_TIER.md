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
- **Storage** — private host-meeting-files bucket. Uploads are limited to 50 MB and an allowlist of PDF, image and video MIME types. The Edge Function returns ten-minute signed read URLs, and only currently admitted participants (including the host) can request them.
- **Edge Functions** — host-meeting validates the caller's Supabase Auth session, room password/host key, participant membership and host-only actions. Room creation atomically locks and consumes its payment intent in one Postgres transaction. The single `paystack-webhook` endpoint routes Host Meeting references (`VENUSHM-`) alongside Movie Shop and quotation references, verifies the signature and re-verifies the transaction with Paystack. The dedicated `host-meeting-paystack-webhook` function remains deployed for direct testing only; do not configure it as the merchant webhook URL.
- **PGlite + GitHub Actions** — migrations and RLS policies are exercised in an in-memory Postgres-compatible database. CI also type-checks both Edge Functions.

## Guest identity and authorization

The browser signs in with Supabase Anonymous Auth when no Venus account session exists. This gives each guest a real Auth UID so private Realtime policies can authorize that attendee without requiring an email/password account.

The migration modifies the existing private.handle_new_venus_user() trigger carefully:
- anonymous meeting users do not get incomplete client/freelancer profiles;
- Google OAuth onboarding continues to create an incomplete profile and use the existing complete_venus_oauth_profile() flow;
- ordinary Venus signups retain the existing required profile validation.

Room passwords and host keys are stored as salted PBKDF2-SHA-256 hashes. The host key is returned only once at room creation. Clients cannot directly insert or update room, participant, message, file-metadata or payment records. Browser clients also cannot read the password or host-key hash columns.

Waiting, rejected, removed and former participants cannot read chat, other participants' user IDs, file metadata or stored files. Waiting guests may read the meeting row and their own participant record, and they listen on a private lobby Realtime topic until the host admits them. Chat, files, signed URLs and meeting events are limited to currently admitted participants and the host. A removed or rejected guest cannot rejoin with the password until the host re-admits them.

## Payment flow

Existing meeting pricing is retained at **USD 5/hour**:
- prepaid meetings start an M-Pesa STK prompt before the room is created. If checkout succeeds but room creation fails, or the host refreshes or goes back, the unused paid or pending intent stays on the server. The signed-in host can resume that payment instead of paying again;
- metered meetings create a pending billing record and calculate started minutes when the meeting ends. The room is closed even if the M-Pesa prompt cannot be sent. Venus then records an unpaid invoice that the host can pay later. Metered meetings have a maximum duration of 8 hours;
- a host cannot start another metered meeting while an unpaid metered invoice remains;
- the M-Pesa callback stores every raw payload, matches a callback that arrived before the CheckoutRequestID was saved, and moves a late success on a failed or expired intent to `needs_review` instead of dropping it. `PAYMENT_SUCCEEDED` is written only after the payment row is actually updated;
- amount or receipt mismatches are moved to `review_required`, not treated as successful payments.

The create form and room copy cap capacity at 8, matching the server. Capacity is checked before payment. The metered option is hidden or disabled when M-Pesa is unavailable.

## Required Supabase project settings

Current production configuration:

1. **Anonymous Sign-ins are enabled** in the existing Supabase project. This is required for password-invited guests who do not have Venus accounts.
2. Current Edge Function settings:
   - `PAYSTACK_SECRET_KEY` — configured as a test key (`sk_test_...`); live keys are rejected.
   - `PAYSTACK_TEST_SECRET_KEY` — optional dedicated test-key override.
   - `VENUS_PUBLIC_URL` — configured as `https://venuswork.co.ke`.
   - `PAYSTACK_WEBHOOK_SECRET` — not yet configured; add the matching test-mode signing secret from Paystack Dashboard directly in Supabase.
   - `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL` — optional TURN service credentials. Without these, the browser uses STUN only; some restrictive NAT/firewall combinations may fail to establish media.
3. Keep the single Paystack webhook URL set to the central handler:
   https://xfaiafiftivdekhuqwnz.supabase.co/functions/v1/paystack-webhook
   Do not register the separate `host-meeting-paystack-webhook` URL; Paystack has one webhook URL per merchant integration.
4. Verify the merchant's Paystack test account accepts USD. Do not silently convert to KES without an agreed FX source/rate.

## Admin management

Venus owners, and staff granted the **Virtual meetings** (`meetings.manage`) permission under *Team and access*, manage every room at **/admin/saas/meetings**:

- list meetings by status (live, scheduled, ended, expired) or search by code, title or host email;
- see who is in the room or waiting in the lobby, shared file metadata and Paystack payment records;
- end a meeting for everyone, or remove a guest. Both run through the `host-meeting` Edge Function (`admin-end`, `admin-remove`) so connected attendees are notified in real time, and both are written to `audit_log`. An administrator can end a metered meeting without supplying a phone number; the invoice stays unpaid for the host to settle later.

Meeting passwords, host keys, chat content and file contents are never returned to the admin dashboard. The read functions are `admin_host_meetings` and `admin_host_meeting_detail` (migration `20261222134945_admin_virtual_meetings.sql`).

## Deployment safety

The production migration and required Edge Functions are deployed. GitHub Actions passed the full PGlite/RLS suite, Host Meeting tests, TypeScript/Deno checks and production build before merge. No paid Supabase branch or second project was created.

The production migration list still has older historical drift (documented in
`docs/DATABASE_MIGRATIONS.md`). Do not run `supabase db push` until those
legacy entries are reconciled with the supported Supabase CLI migration-repair
workflow. Future production changes still require owner approval.

## Known limitations

- TURN is optional and not currently configured. STUN-only WebRTC can be unreliable on some networks.
- `PAYSTACK_WEBHOOK_SECRET` is not yet configured. The legacy signature fallback remains available, but the current Paystack signature format requires the matching test webhook secret.
- A real test-card checkout has not yet been completed; USD eligibility must be confirmed in Paystack test mode.
- Realtime WebRTC is a peer mesh; room capacity is capped at eight participants in the catalogue, create form and server.
- Meeting file cleanup/retention automation is not yet configured.
- Live Paystack transactions remain disabled; Host Meeting accepts test keys only until a separately approved go-live change.

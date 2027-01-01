# Gemma — Venus admin assistant

Gemma is the owner-only AI operations assistant in the React admin workspace at
`/admin/saas/gemma`. The public business website is
[venuswork.co.ke](https://venuswork.co.ke).

## Access and approval model

- The React page is visible to the Venus owner only.
- Every Edge Function request authenticates the Supabase user with `auth.getUser()` and checks the user's ID against `public.admin_users`. Gemma does not require staff AAL2; the owner password session used by the admin workspace is accepted.
- Read operations use allow-listed queries and existing admin RPCs. Gemma has no
  arbitrary SQL execution tool.
- Every Venus record write is prepared as a ten-minute approval request in the existing
  `public.ivy_action_requests` queue. Nothing changes until the owner approves
  the request in Gemma.
- Gemma can hand a task to the owner's external assistant, Grok Bot, when the
  owner asks to involve Grok Bot or asks for work Gemma cannot do in the
  dashboard. That handoff does not change Venus records. See `docs/GROK_BOT.md`.
- Approved actions are revalidated before execution. Shop product edits use the
  existing `admin_save_shop_product` RPC; shop fulfilment uses
  `admin_set_shop_order_fulfilment`; ending a live meeting uses the existing
  `host-meeting` admin action.
- Gemma cannot change staff permissions, owner access, API keys, payment
  credentials, webhook secrets, payment provider settings, movie distribution
  rights, test-only flags or licence status. It can read finance data but cannot
  initiate provider refunds or issue payment links.

## Business knowledge

The live `public.service_catalog` table is the source of truth for Venus
services, descriptions, package tiers and prices. Gemma must call
`list_services` before describing the service catalogue or quoting a price.
The assistant must not infer services from stale prompts or invent packages.

Gemma can read the current admin workspace data for service requests and quotes,
customer orders, clients and freelancers, team and career applications,
marketplace jobs and contracts, Venus Shop products and orders, Movie Shop
products and orders, product enquiries, payment records, refunds, expenses,
projects, project members and updates, Host Meetings and attendance/file metadata, team directory and staff permission assignments, admin notifications, audit history, homepage showcase items, FX rates and workspace settings.

## Voice

Gemma supports two voice paths:

1. Turn-based record-and-send: the browser records a short clip with
   `MediaRecorder`, `gemma-assistant` forwards it to ElevenLabs Scribe
   (`scribe_v3`), the transcript goes through the same Anthropic chat/tool
   workflow as text, and the reply can be converted to MP3 with ElevenLabs
   Text-to-Speech.
2. Live call: the owner starts **Live call** on the Gemma page.
   `gemma-voice-session` checks that the caller is the Venus owner, then
   returns an ElevenLabs Conversational AI signed URL. The live agent calls
   `ask_venus_gemma`, which uses the same `gemma-assistant` chat workflow.

Audio is not written to a Venus database table by this feature. It is sent to
ElevenLabs for transcription or the live conversation; review the provider's
account and data-retention settings separately. The browser never receives
either provider API key.

The default TTS voice ID is `6fLd3vCll0LutxnciLI8`. Override it with
`GEMMA_ELEVENLABS_VOICE_ID`. The default TTS model is
`eleven_flash_v2_5`.

## Required server-side secrets

Configure these in Supabase **Project → Edge Functions → Secrets** for project
`xfaiafiftivdekhuqwnz`:

- `ANTHROPIC_API_KEY`
- `ELEVENLABS_API_KEY`

Optional:

- `GEMMA_ANTHROPIC_MODEL` (defaults to `claude-sonnet-5-5`)
- `GEMMA_ELEVENLABS_VOICE_ID` (defaults to the Jesse voice above)
- `GEMMA_ELEVENLABS_TTS_MODEL` (defaults to `eleven_flash_v2_5`)
- `GROK_BOT_WEBHOOK_SECRET` (required for Grok Bot handoffs)
- `GROK_BOT_WEBHOOK_URL` (optional; defaults to the Grok Bot automation webhook)

Do not put credentials in source files, frontend variables, commits or chat
messages. Do not commit a local `.env`.

## ElevenLabs CLI onboarding

Run in the Venus repository:

```bash
npx -y @elevenlabs/cli@latest onboard init
npx -y @elevenlabs/cli@latest onboard check --env-path .env
```

Create an ElevenLabs API key in the ElevenLabs account and store it locally in
an ignored `.env` or in the environment's secret manager. Share only the
onboarding check result, never the key. The same API key must also be added to
Supabase Edge Function secrets for production voice mode.

## Deployment order

1. Configure both server-side API secrets.
2. Apply the Gemma action-type migration.
3. For Grok Bot handoffs, apply `20261231180000_grok_handoffs.sql`, set
   `GROK_BOT_WEBHOOK_SECRET`, and deploy `grok-handoff` as well as
   `gemma-assistant`. See `docs/GROK_BOT.md`.
4. Deploy the `gemma-assistant` Edge Function.
5. Deploy `gemma-voice-session` if the owner will use **Live call**.
6. Deploy the React application.
7. Sign in as the owner and test chat, read tools, proposal/approval/rejection,
   Grok Bot handoff, microphone permission, transcription, TTS and Live call.


The owner-only `status` request reports whether the server-side `ANTHROPIC_API_KEY` and `ELEVENLABS_API_KEY` environment variables are present. It returns boolean readiness only; secret values never leave Supabase. Provider connectivity is verified by a successful chat, transcription or speech request.

## Grok Bot

Gemma can send a task to Grok Bot with the `handoff_to_grok_bot` tool, or the
owner can use **Ask Grok Bot** in the Gemma chat. Status and replies appear
live on the Gemma page. Setup, the webhook body and the reply fields are in
`docs/GROK_BOT.md`.

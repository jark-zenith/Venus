# Gemma — Venus admin assistant

Gemma is the owner-only AI operations assistant in the React admin workspace at
\`/admin/saas/gemma\`. The public business website is
[venuswork.co.ke](https://venuswork.co.ke).

## Access and approval model

- The React page is visible to the Venus owner only.
- Every Edge Function request authenticates the Supabase user, requires an verified Venus owner identity
  session, and checks the user's ID against \`public.admin_users\`.
- Read operations use allow-listed queries and existing admin RPCs. Gemma has no
  arbitrary SQL execution tool.
- Every write is prepared as a ten-minute approval request in the existing
  \`public.ivy_action_requests\` queue. Nothing changes until the owner approves
  the request in Gemma.
- Approved actions are revalidated before execution. Shop product edits use the
  existing \`admin_save_shop_product\` RPC; shop fulfilment uses
  \`admin_set_shop_order_fulfilment\`; ending a live meeting uses the existing
  \`host-meeting\` admin action.
- Gemma cannot change staff permissions, owner access, API keys, payment
  credentials, webhook secrets, payment provider settings, movie distribution
  rights, test-only flags or licence status. It can read finance data but cannot
  initiate provider refunds or issue payment links.

## Business knowledge

The live \`public.service_catalog\` table is the source of truth for Venus
services, descriptions, package tiers and prices. Gemma must call
\`list_services\` before describing the service catalogue or quoting a price.
The assistant must not infer services from stale prompts or invent packages.

Gemma can read the current admin workspace data for service requests and quotes,
customer orders, clients and freelancers, team and career applications,
marketplace jobs and contracts, Venus Shop products and orders, Movie Shop
products and orders, product enquiries, payment records, refunds, expenses,
projects, project members and updates, Host Meetings and attendance/file metadata, team directory and staff permission assignments, admin notifications, audit history, homepage showcase items, FX rates and workspace settings.

## Voice

Voice mode is a turn-based record-and-send conversation:

1. The browser records a short audio clip with \`MediaRecorder\`.
2. The authenticated Edge Function forwards the clip to ElevenLabs Scribe
   (\`scribe_v2\`) for transcription.
3. The transcript is sent through the same Anthropic chat/tool workflow as text.
4. The reply can be converted to MP3 with ElevenLabs Text-to-Speech.

Audio is not written to a Venus database table by this feature. It is sent to
ElevenLabs for transcription; review the provider's account and data-retention
settings separately. The browser never receives either provider API key.

The default voice is Jesse
(\`GWbdtRVAGfxByHrmRcdM\`). Override it with
\`GEMMA_ELEVENLABS_VOICE_ID\`. The default TTS model is
\`eleven_flash_v2_5\`.

## Required server-side secrets

Configure these in Supabase **Project → Edge Functions → Secrets** for project
\`xfaiafiftivdekhuqwnz\`:

- \`ANTHROPIC_API_KEY\`
- \`ELEVENLABS_API_KEY\`

Optional:

- \`GEMMA_ANTHROPIC_MODEL\` (defaults to \`claude-sonnet-5-5\`)
- \`GEMMA_ELEVENLABS_VOICE_ID\` (defaults to the Jesse voice above)
- \`GEMMA_ELEVENLABS_TTS_MODEL\` (defaults to \`eleven_flash_v2_5\`)

Do not put credentials in source files, frontend variables, commits or chat
messages. Do not commit a local \`.env\`.

## ElevenLabs CLI onboarding

Run in the Venus repository:

\`\`\`bash
npx -y @elevenlabs/cli@latest onboard init
npx -y @elevenlabs/cli@latest onboard check --env-path .env
\`\`\`

Create an ElevenLabs API key in the ElevenLabs account and store it locally in
an ignored \`.env\` or in the environment's secret manager. Share only the
onboarding check result, never the key. The same API key must also be added to
Supabase Edge Function secrets for production voice mode.

## Deployment order

1. Configure both server-side API secrets.
2. Apply the Gemma action-type migration.
3. Deploy the \`gemma-assistant\` Edge Function.
4. Deploy the React application.
5. Sign in as the owner with an verified Venus owner identity session and test chat, read tools,
   proposal/approval/rejection, microphone permission, transcription and TTS.

The current implementation uses turn-based recording rather than a continuous
real-time Conversational AI session.


The owner-only `status` request reports whether the server-side `ANTHROPIC_API_KEY` and `ELEVENLABS_API_KEY` environment variables are present. It returns boolean readiness only; secret values never leave Supabase. Provider connectivity is verified by a successful chat, transcription or speech request.

# Public Ivy assistant

Ivy is the public-facing Venus Digital Solutions assistant. The existing ivy-assistant Edge Function remains the separate authenticated admin assistant and is not exposed by this feature.

## Experience

- Floating Ask Ivy launcher on React storefront, authentication and client-workspace routes.
- The same launcher is loaded on public legacy pages through the existing chat-widget loader.
- Admin routes explicitly destroy/hide the public widget.
- Chat mode answers questions about Venus services, packages and public website workflows.
- Voice mode is push-to-talk: browser microphone capture, ElevenLabs Scribe transcription, Anthropic response, and ElevenLabs speech playback.
- Conversation history stays in the browser session; the public assistant does not write customer or visitor records.

## Data and security

- The Edge Function uses only the Supabase anon/publishable key.
- It reads active rows from public.service_catalog under the existing public-read-active RLS policy.
- It does not use a service-role client, admin tables, admin tools, payment tools, or customer-private records.
- The endpoint is configured with verify_jwt = false so public visitors can use it. CORS origin validation, request-size checks, bounded conversation history and best-effort per-isolate rate limiting are applied in the function.
- Anthropic and ElevenLabs credentials are read only from Supabase Edge Function environment variables. No provider key is shipped to the browser.

## Configuration

Required existing Edge Function secrets:
- ANTHROPIC_API_KEY
- ELEVENLABS_API_KEY
- SUPABASE_URL
- SUPABASE_ANON_KEY (or SUPABASE_PUBLISHABLE_KEY)

Optional:
- SITE_ORIGIN
- IVY_PUBLIC_ANTHROPIC_MODEL
- IVY_ELEVENLABS_VOICE_ID

The default model is claude-sonnet-5-5. Voice uses Scribe v3 and Eleven Flash v2.5.

## Verification

CI runs Deno type-checking for the new Edge Function, browser JavaScript syntax checks, the Node regression tests, TypeScript checks, the existing test suite, the production build and route checks. Live provider requests require the Edge Function to be deployed and should be verified after production deployment.

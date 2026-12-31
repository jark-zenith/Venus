# Public Ivy assistant

Ivy is the public-facing Venus Digital Solutions assistant. The existing `ivy-assistant` Edge Function remains the separate authenticated admin assistant and is not exposed by this feature.

## Experience

- The same floating Ask Ivy launcher is mounted on React storefront/workspace routes and public legacy pages through the shared `IvyWidgetLoader`.
- Admin routes explicitly destroy or omit the public widget.
- Chat mode uses the `ivy-public-assistant` Edge Function and answers from the active public service catalogue, which is loaded from `public.service_catalog` for each text request.
- Live voice mode uses the ElevenLabs Conversational AI agent configured for public Ivy. The browser SDK is provided by the shared loader on both React and legacy routes.
- Voice-note mode remains available as a fallback: browser microphone capture, ElevenLabs Scribe transcription, Anthropic response and ElevenLabs speech playback.
- Closing the chat panel does not end an active live call. The customer can return to the panel to view the transcript or explicitly end the call.
- Conversation history stays in the browser session; the public assistant does not write customer or visitor records.

## Customer knowledge and behaviour

- Ivy explains Venus Digital Solutions' active services, Core/Growth/Advanced packages and indicative prices using the live service catalogue in text mode.
- The ElevenLabs voice agent is trained with the current 11-service catalogue snapshot, customer conversation guidance, quotation workflow, website destinations and public/private boundaries.
- Package prices are indicative; the approved written quotation and scope are authoritative.
- Ivy must not invent stock, delivery, warranty, payment, booking, rights, refund or timeline details.
- The public freelancer marketplace is described as opening soon and must not be presented as an active hiring marketplace.
- Venus Shop and Movie Shop inventory information must come from their live listings, not guessed from the service catalogue.

## Data and security

- The Edge Function uses only the Supabase anon/publishable key.
- It reads active rows from `public.service_catalog` under the existing public-read-active RLS policy.
- It does not use a service-role client, admin tables, admin tools, payment tools or customer-private records.
- The endpoint is configured with `verify_jwt = false` so public visitors can use it. CORS origin validation, request-size checks, bounded conversation history and best-effort per-isolate rate limiting are applied in the function.
- Anthropic and ElevenLabs credentials are read only from Supabase Edge Function environment variables. No provider key is shipped to the browser.
- The live voice session uses the public Ivy agent ID in `assets/js/chat-widget.js`; it must never be replaced with the private Gemma agent ID.

## Configuration

Required existing Edge Function secrets:
- `ANTHROPIC_API_KEY`
- `ELEVENLABS_API_KEY`
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY` (or `SUPABASE_PUBLISHABLE_KEY`)

Optional:
- `SITE_ORIGIN`
- `IVY_PUBLIC_ANTHROPIC_MODEL`
- `IVY_ELEVENLABS_VOICE_ID`

The default text model is `claude-sonnet-5-5`. Voice uses the configured ElevenLabs Conversational AI agent. Voice-note fallback uses Scribe v3 and Eleven Flash v2.5.

## Verification

CI runs Deno type-checking for the public Edge Function, browser JavaScript syntax checks, Node regression tests, TypeScript checks, the existing test suite, the production build and route checks. Live provider microphone sessions require a deployed website and should be verified in a real browser after deployment.

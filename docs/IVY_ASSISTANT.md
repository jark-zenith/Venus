# Ivy AI — Venus Admin Assistant

Ivy is loaded only by `src/legacy-pages/admin/index.html`. The public website and other workspaces do not load her interface.

## Runtime

- Browser UI: `assets/js/ivy-assistant.js`
- Styling: `assets/css/ivy-assistant.css`
- Edge Function: `supabase/functions/ivy-assistant/index.ts`
- Approval queue: `public.ivy_action_requests`
- Project: `xfaiafiftivdekhuqwnz`

The Edge Function verifies the caller's Supabase session and checks `public.admin_users` before reading data, preparing actions or executing an approved action. The function uses a server-side service-role client; the browser never receives the service-role key or Anthropic key.

## Anthropic secret

Set the key as a Supabase Edge Function secret. Do not put it in source code, browser configuration, `.env.example`, GitHub, chat messages or client-side environment variables.

From a trusted terminal with the Supabase CLI authenticated:

```bash
read -s ANTHROPIC_API_KEY
supabase secrets set ANTHROPIC_API_KEY="$ANTHROPIC_API_KEY" --project-ref xfaiafiftivdekhuqwnz
unset ANTHROPIC_API_KEY
```

Optional model override:

```bash
supabase secrets set IVY_ANTHROPIC_MODEL="claude-sonnet-4-5-20250929" --project-ref xfaiafiftivdekhuqwnz
```

After setting the secret, send a test message from `/admin/`. The assistant currently returns a clear configuration error until `ANTHROPIC_API_KEY` exists.

## Approval model

Ivy can read allow-listed admin records and navigate to existing dashboard sections. Writes are prepared as short-lived records in `ivy_action_requests` and expire after ten minutes. The only execution path is the Edge Function's `approve` mode, which checks the authenticated admin ID, pending status and expiry, claims the request once, and executes a fixed allow-listed database update. Rejecting an action does not modify the target record.

The current write tools cover Venus team applications, career application review and meeting fields, quote request status, visitor message status, marketplace job status, contract status, and account verification/suspension state. The assistant must not claim to send a calendar invitation: the existing Venus career workflow stores a meeting time and HTTPS meeting link.

## Verification

1. Sign in with an account present in `public.admin_users`.
2. Open `/admin/`; confirm Ivy appears in the lower-right corner.
3. Open a public page and a client/freelancer page; confirm Ivy is absent.
4. With the Anthropic secret configured, ask Ivy for pending team applications.
5. Ask Ivy to prepare a harmless status update; confirm the approval card appears and the record remains unchanged before approval.
6. Reject one prepared action and verify no change.
7. Approve a separate prepared action and verify the updated record and `ivy_action_requests` status.
8. Test read-aloud and the reduced-motion browser setting.
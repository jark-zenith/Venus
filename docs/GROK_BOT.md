# Grok Bot handoffs from Gemma

Gemma can hand a task to the owner's external assistant, Grok Bot, and show
Grok Bot's reply in the Gemma admin chat at `/admin/saas/gemma`.

Gemma conversations are not stored in a Venus table, so a handoff is tied to
the signed-in owner (`created_by`, `admin_email`) and the task text. There is
no separate Gemma conversation reference.

## How it works

1. The Venus owner asks Gemma to involve Grok Bot, asks Gemma for work outside
   the Venus dashboard (for example client outreach, social media marketing,
   research or emailing customers), or uses **Ask Grok Bot** in the Gemma chat.
2. The `grok-handoff` Edge Function, or Gemma's `handoff_to_grok_bot` tool,
   checks that the caller is an owner in `public.admin_users`. Listing
   handoffs returns only rows created by that signed-in owner.
3. The server inserts a row in `public.grok_handoffs` with status `pending`.
4. The server POSTs JSON to the Grok Bot webhook:

   ```json
   {
     "handoff_id": "<uuid>",
     "task": "<owner task>",
     "admin_email": "<owner email>",
     "context": {}
   }
   ```

   The request uses `Authorization: Bearer <GROK_BOT_WEBHOOK_SECRET>`. The
   webhook URL comes from `GROK_BOT_WEBHOOK_URL`, or the default below.
5. If the webhook accepts the request, the row status becomes `sent`. If the
   secret is missing or the webhook fails, the status becomes `failed` and
   `error` is stored.
6. Grok Bot replies through its own privileged Supabase connection by updating
   the same row: `status` (`done`, `needs_approval` or `failed`), `reply` and
   `replied_at`.
7. The Gemma page loads recent handoffs and subscribes to live changes, so the
   status and reply appear in the chat.

Owner admins can select and insert handoff rows. Anonymous users have no
access. Browser clients cannot update a reply. Grok Bot must use a connection
that can update `public.grok_handoffs` (the service role bypasses RLS).

A handoff does not change Venus records and does not go through the
`ivy_action_requests` approval queue. If Grok Bot sets `needs_approval`, Gemma
shows the reply and waits for the owner to review it.

## Setup

Do not put the webhook secret in frontend code, commits or chat.

1. Apply the migration `supabase/migrations/20261231180000_grok_handoffs.sql`
   to the Venus Supabase project. Follow `docs/DATABASE_MIGRATIONS.md`: add
   the new file, do not edit applied migrations, and do not run
   `supabase db push` until the known legacy history drift is repaired.
2. Set the Edge Function secrets. The owner supplies the secret value:

   ```bash
   supabase secrets set GROK_BOT_WEBHOOK_SECRET='<owner-supplied secret>'
   ```

   Optional, if the webhook URL is not the default:

   ```bash
   supabase secrets set GROK_BOT_WEBHOOK_URL='https://api2.cursor.sh/automations/webhook/99139a96-7dc0-5f91-9036-12d5e218289a'
   ```

   Default webhook URL:
   `https://api2.cursor.sh/automations/webhook/99139a96-7dc0-5f91-9036-12d5e218289a`

3. Deploy the Edge Functions:

   ```bash
   supabase functions deploy grok-handoff
   supabase functions deploy gemma-assistant
   ```

4. Deploy the React application so the Gemma page includes **Ask Grok Bot**
   and the live handoff cards.
5. Sign in as the Venus owner and send a short test task from Gemma.

## How an admin triggers a handoff

- Type the task in the Gemma chat and choose **Ask Grok Bot**.
- Or ask Gemma in chat or live voice to involve Grok Bot, or ask for work
  Gemma cannot do in the dashboard. Gemma then calls `handoff_to_grok_bot`.

The handoff card shows the task, status and Grok Bot's reply when it arrives.

## Secrets

Configure these in Supabase **Project → Edge Functions → Secrets**:

- `GROK_BOT_WEBHOOK_SECRET` (required)
- `GROK_BOT_WEBHOOK_URL` (optional)

The browser never receives either value.

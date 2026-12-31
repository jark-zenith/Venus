// Starts a wallet top-up. Closed until the owner enables payments in city_settings and sets PAYSTACK_SECRET_KEY.
import { createClient } from 'npm:@supabase/supabase-js@2'
const cors = { 'access-control-allow-origin': Deno.env.get('CITY_ORIGIN') ?? 'http://localhost:3000', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', vary: 'origin' }
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' })
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data } = await admin.auth.getUser((req.headers.get('authorization') ?? '').replace(/^Bearer /, ''))
  if (!data.user?.email) return reply(401, { error: 'Please sign in first' })
  const usd = (await req.json().catch(() => ({})))?.usd
  if (!Number.isInteger(usd) || usd < 1 || usd > 500) return reply(400, { error: 'Choose a whole amount from $1 to $500' })

  const { data: s } = await admin.from('city_settings').select('payments_enabled,payment_mode,provider').single()
  const secret = Deno.env.get('PAYSTACK_SECRET_KEY') ?? ''
  if (!s?.payments_enabled) return reply(403, { error: 'Top-ups are not open yet' })
  // The key must match the chosen mode, so a test setup can never take real money.
  if (s.provider !== 'paystack' || !secret.startsWith(`sk_${s.payment_mode}_`)) return reply(503, { error: 'Payments are not set up correctly' })

  const { data: t, error } = await admin.rpc('create_topup', { p_user: data.user.id, p_usd: usd }).single<any>()
  if (error) { console.error(error.message); return reply(500, { error: 'The top-up could not start' }) }
  const r = await fetch('https://api.paystack.co/transaction/initialize', { method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
    body: JSON.stringify({ email: data.user.email, amount: t.amount_minor, currency: t.currency, reference: t.reference, callback_url: `${cors['access-control-allow-origin']}/?topup=1` }) })
  const p = await r.json().catch(() => null)
  if (!r.ok || !p?.data?.authorization_url) { console.error('Paystack initialize failed', r.status); await admin.rpc('fail_topup', { p_reference: t.reference }); return reply(502, { error: 'The payment provider did not respond. Please try again' }) }
  return reply(200, { url: p.data.authorization_url })
})

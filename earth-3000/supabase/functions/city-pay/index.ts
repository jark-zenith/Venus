// Starts an M-Pesa top-up (STK push). The server sets the amount; the browser only picks whole dollars and a phone number.
// Closed until the owner opens payments with provider = 'mpesa'. Credits are issued only by city-pay-callback.
import { createClient } from 'npm:@supabase/supabase-js@2'

const env = (k: string) => Deno.env.get(k) ?? ''
const ORIGINS = ['https://venuswork.co.ke', 'https://www.venuswork.co.ke', 'http://localhost:3000', env('CITY_ORIGIN')].filter(Boolean)
const cors = (req: Request) => { const o = req.headers.get('origin') ?? ''; return { ...(ORIGINS.includes(o) ? { 'access-control-allow-origin': o } : {}), 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', vary: 'origin' } }
const phoneOf = (v: unknown) => { const d = String(v ?? '').replace(/[\s+()-]/g, ''); return /^0[17]\d{8}$/.test(d) ? '254' + d.slice(1) : /^254[17]\d{8}$/.test(d) ? d : null }

Deno.serve(async (req: Request) => {
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'content-type': 'application/json', 'cache-control': 'no-store' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) })
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' })
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
  const { data: who } = await db.auth.getUser((req.headers.get('authorization') ?? '').replace(/^Bearer /, ''))
  if (!who.user) return reply(401, { error: 'Please sign in first' })
  const body = await req.json().catch(() => ({})), usd = body?.usd, phone = phoneOf(body?.phone)
  if (!Number.isInteger(usd) || usd < 1 || usd > 500) return reply(400, { error: 'Choose a whole amount from $1 to $500' })
  if (!phone) return reply(400, { error: 'Enter a Kenyan M-Pesa number, such as 0712 345 678' })

  const { data: s } = await db.from('city_settings').select('payments_enabled,payment_mode,provider').single()
  if (!s?.payments_enabled || s.provider !== 'mpesa') return reply(403, { error: 'Top-ups are not open yet' })
  const live = env('MPESA_ENV') === 'production', base = live ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke'
  const missing = ['MPESA_ENV', 'MPESA_TRANSACTION_TYPE', 'MPESA_CONSUMER_KEY', 'MPESA_CONSUMER_SECRET', 'MPESA_SHORTCODE', 'MPESA_PARTYB', 'MPESA_PASSKEY', 'MPESA_CALLBACK_TOKEN'].filter((k) => !env(k))
  // The keys must match the chosen mode, so a test setup can never take real money.
  if (missing.length || env('MPESA_CALLBACK_TOKEN').length < 24 || live !== (s.payment_mode === 'live')) { console.error('M-Pesa is not set up', missing.join(', ') || 'MPESA_ENV does not match payment_mode, or MPESA_CALLBACK_TOKEN is under 24 characters'); return reply(503, { error: 'Payments are not set up correctly' }) }

  const fx = await fetch('https://api.frankfurter.dev/v2/rates?base=USD&quotes=KES', { signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
  const rate = Number((Array.isArray(fx) ? fx[0] : fx)?.rate)
  if (!(rate >= 50 && rate <= 500)) return reply(503, { error: 'Today\'s exchange rate is not available. Please try again soon' })
  const { data: t, error } = await db.rpc('create_mpesa_topup', { p_user: who.user.id, p_usd: usd, p_rate: rate, p_phone_last4: phone.slice(-4) }).single<any>()
  if (error) { if (error.code === 'P0002') return reply(429, { error: 'A payment is already waiting on your phone. Finish it or wait two minutes' }); console.error(error.message); return reply(500, { error: 'The top-up could not start' }) }

  const kes = t.amount_minor / 100, at = new Date(Date.now() + 3 * 3600e3).toISOString().replace(/[-:T]/g, '').slice(0, 14)
  // The callback always points at this project, whatever else the Safaricom account is used for.
  const callback = `${env('SUPABASE_URL')}/functions/v1/city-pay-callback?ref=${t.reference}&token=${encodeURIComponent(env('MPESA_CALLBACK_TOKEN'))}`
  let sent = false
  try {
    const auth = await fetch(`${base}/oauth/v1/generate?grant_type=client_credentials`, { headers: { authorization: 'Basic ' + btoa(`${env('MPESA_CONSUMER_KEY')}:${env('MPESA_CONSUMER_SECRET')}`) }, signal: AbortSignal.timeout(15000) })
    if (!auth.ok) throw new Error(`Daraja sign-in failed: ${auth.status}`)
    const token = (await auth.json()).access_token
    sent = true
    const r = await fetch(`${base}/mpesa/stkpush/v1/processrequest`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ BusinessShortCode: env('MPESA_SHORTCODE'), Password: btoa(`${env('MPESA_SHORTCODE')}${env('MPESA_PASSKEY')}${at}`), Timestamp: at, TransactionType: env('MPESA_TRANSACTION_TYPE'), Amount: kes, PartyA: phone, PartyB: env('MPESA_PARTYB'), PhoneNumber: phone, CallBackURL: callback, AccountReference: 'VENUSCITY', TransactionDesc: 'City credits' }) })
    const p = await r.json().catch(() => null)
    if (p && (!r.ok || p.ResponseCode !== '0' || !p.CheckoutRequestID)) { sent = false; throw new Error(`STK push refused: ${r.status} ${p.errorCode ?? p.ResponseCode ?? ''} ${p.errorMessage ?? p.ResponseDescription ?? ''}`) }
    if (!p) throw new Error(`STK push gave no readable answer: ${r.status}`)
    const saved = await db.rpc('save_mpesa_request', { p_reference: t.reference, p_checkout: String(p.CheckoutRequestID) })
    if (saved.error) console.error('Checkout ID not saved', t.reference, saved.error.message)
  } catch (e) {
    console.error(e instanceof Error ? e.message : 'M-Pesa failed')
    // If the prompt may have reached the phone, leave the top-up pending so a real payment is still credited.
    if (!sent) await db.rpc('fail_topup', { p_reference: t.reference })
    return reply(502, { error: sent ? 'M-Pesa was slow to answer. If a prompt appears on your phone you can still pay, and your credits will follow' : 'M-Pesa could not start the payment. Please try again' })
  }
  return reply(200, { reference: t.reference, amount_kes: kes, test: !live })
})

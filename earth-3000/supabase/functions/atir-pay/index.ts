// Orders from ATIR Network, paid in Kenyan shillings to ATIR's own Buy Goods till. Venus Coins are never involved.
// With ATIR's own Daraja keys the phone gets an M-Pesa prompt. Without them the visitor is shown the till and the amount.
// Secrets, all ATIR's own: ATIR_MPESA_ENV (production), ATIR_MPESA_CONSUMER_KEY, ATIR_MPESA_CONSUMER_SECRET, ATIR_MPESA_SHORTCODE, ATIR_MPESA_PASSKEY, ATIR_MPESA_CALLBACK_TOKEN.
import { createClient } from 'npm:@supabase/supabase-js@2'

const env = (k: string) => Deno.env.get(k) ?? ''
const ORIGINS = ['https://venuswork.co.ke', 'https://www.venuswork.co.ke', 'http://localhost:3000', env('CITY_ORIGIN')].filter(Boolean)
const cors = (req: Request) => { const o = req.headers.get('origin') ?? ''; return { ...(ORIGINS.includes(o) ? { 'access-control-allow-origin': o } : {}), 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', vary: 'origin' } }
const KEYS = ['ATIR_MPESA_ENV', 'ATIR_MPESA_CONSUMER_KEY', 'ATIR_MPESA_CONSUMER_SECRET', 'ATIR_MPESA_SHORTCODE', 'ATIR_MPESA_PASSKEY', 'ATIR_MPESA_CALLBACK_TOKEN']
const API = 'https://api.safaricom.co.ke'
/** What is still needed before prompts can be sent. Practice mode is refused, because a practice payment must never release a real bundle. */
const missing = () => [...KEYS.filter((k) => !env(k)), ...(env('ATIR_MPESA_ENV') && env('ATIR_MPESA_ENV') !== 'production' ? ['ATIR_MPESA_ENV must be production'] : []), ...(env('ATIR_MPESA_CALLBACK_TOKEN') && env('ATIR_MPESA_CALLBACK_TOKEN').length < 24 ? ['ATIR_MPESA_CALLBACK_TOKEN must have at least 24 characters'] : [])]

Deno.serve(async (req: Request) => {
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'content-type': 'application/json', 'cache-control': 'no-store' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) })
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' })
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
  const { data: who } = await db.auth.getUser((req.headers.get('authorization') ?? '').replace(/^Bearer /, ''))
  if (!who.user) return reply(401, { error: 'Please sign in first' })
  const body = await req.json().catch(() => ({})), need = missing()

  if (body?.action === 'status') {
    const { data: admin } = await db.rpc('is_city_admin', { p_user: who.user.id })
    return admin === true ? reply(200, { missing: need }) : reply(403, { error: 'City owner access only' })
  }
  if (typeof body?.package !== 'string' || !/^[0-9a-f-]{36}$/.test(body.package) || typeof body?.phone !== 'string' || body.phone.length > 20 || !Number.isInteger(body?.price)) return reply(400, { error: 'Choose an offer and enter a Safaricom number' })
  const prompt = !need.length
  const { data: o, error } = await db.rpc('atir_create_order', { p_user: who.user.id, p_package: body.package, p_phone: body.phone, p_price: body.price, p_method: prompt ? 'prompt' : 'till' }).single<any>()
  if (error) {
    const known: Record<string, number> = { P0002: 429, P0003: 409, '22023': 400, '42501': 403 }
    if (known[error.code]) return reply(known[error.code], { error: error.message })
    console.error('atir-pay', error.message); return reply(500, { error: 'The order could not be made. Please try again' })
  }
  const { data: s } = await db.from('city_settings').select('atir_till').single<any>(), till = s?.atir_till, order = { id: o.id, reference: o.reference, method: o.method, amount_kes: o.price_kes, till }
  if (!till) { await db.rpc('atir_fail', { p_reference: o.reference }); return reply(503, { error: 'The till is not set up' }) }
  if (!prompt) return reply(200, order)

  const at = new Date(Date.now() + 3 * 3600e3).toISOString().replace(/[-:T]/g, '').slice(0, 14), phone = String(o.phone).slice(1)
  const callback = `${env('SUPABASE_URL')}/functions/v1/atir-pay-callback?ref=${o.reference}&token=${encodeURIComponent(env('ATIR_MPESA_CALLBACK_TOKEN'))}`
  let sent = false
  try {
    const auth = await fetch(`${API}/oauth/v1/generate?grant_type=client_credentials`, { headers: { authorization: 'Basic ' + btoa(`${env('ATIR_MPESA_CONSUMER_KEY')}:${env('ATIR_MPESA_CONSUMER_SECRET')}`) }, signal: AbortSignal.timeout(15000) })
    if (!auth.ok) throw new Error(`Daraja sign-in failed: ${auth.status}`)
    const token = (await auth.json()).access_token
    sent = true
    const r = await fetch(`${API}/mpesa/stkpush/v1/processrequest`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ BusinessShortCode: env('ATIR_MPESA_SHORTCODE'), Password: btoa(`${env('ATIR_MPESA_SHORTCODE')}${env('ATIR_MPESA_PASSKEY')}${at}`), Timestamp: at, TransactionType: 'CustomerBuyGoodsOnline', Amount: o.price_kes, PartyA: phone, PartyB: till, PhoneNumber: phone, CallBackURL: callback, AccountReference: 'ATIR', TransactionDesc: 'ATIR bundle' }) })
    const p = await r.json().catch(() => null)
    if (p && (!r.ok || p.ResponseCode !== '0' || !p.CheckoutRequestID)) { sent = false; throw new Error(`STK push refused: ${r.status} ${p.errorCode ?? p.ResponseCode ?? ''} ${p.errorMessage ?? p.ResponseDescription ?? ''}`) }
    if (!p) throw new Error(`STK push gave no readable answer: ${r.status}`)
    const saved = await db.rpc('atir_save_request', { p_reference: o.reference, p_checkout: String(p.CheckoutRequestID) })
    if (saved.error) console.error('atir-pay', 'checkout ID not saved', o.reference, saved.error.message)
  } catch (e) {
    console.error('atir-pay', e instanceof Error ? e.message : 'M-Pesa failed')
    // If the prompt may have reached the phone, the order stays open so a real payment is still matched to it.
    if (!sent) await db.rpc('atir_fail', { p_reference: o.reference })
    return reply(502, { error: sent ? 'M-Pesa was slow to answer. If a prompt appears on the phone you can still pay, and the order will follow' : 'M-Pesa could not start the payment. Please try again' })
  }
  return reply(200, order)
})

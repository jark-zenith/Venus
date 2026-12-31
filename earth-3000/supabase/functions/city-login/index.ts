// Lets someone signed in to Venus Work into Venus City with the same identity. No second password, and nothing is written to Venus Work.
// The browser sends its Venus Work access token. It counts only if Venus Work's public key signed it AND Venus Work says the session is still active.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@6'

const env = (k: string) => Deno.env.get(k) ?? ''
const VENUS = 'https://xfaiafiftivdekhuqwnz.supabase.co', VENUS_KEY = 'sb_publishable_2u7HnUBZEf4zwUGAcdu0nQ_Vpexy08n' // public browser key
const keys = createRemoteJWKSet(new URL(`${VENUS}/auth/v1/.well-known/jwks.json`))
const ORIGINS = ['https://venuswork.co.ke', 'https://www.venuswork.co.ke', env('CITY_ORIGIN')].filter(Boolean)
const cors = (req: Request) => { const o = req.headers.get('origin') ?? ''; return { ...(ORIGINS.includes(o) ? { 'access-control-allow-origin': o } : {}), 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', vary: 'origin' } }

Deno.serve(async (req: Request) => {
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'content-type': 'application/json', 'cache-control': 'no-store' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) })
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' })
  const token = (await req.json().catch(() => null))?.token
  if (typeof token !== 'string' || token.length > 8000) return reply(400, { error: 'Please sign in to Venus Work first' })

  let claims: any
  try { claims = (await jwtVerify(token, keys, { issuer: `${VENUS}/auth/v1`, audience: 'authenticated', algorithms: ['ES256'] })).payload } catch { return reply(401, { error: 'Your Venus Work sign-in has expired. Please sign in again' }) }
  const r = await fetch(`${VENUS}/auth/v1/user`, { headers: { apikey: VENUS_KEY, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) }).catch(() => null)
  if (!r || r.status >= 500) return reply(503, { error: 'Venus Work did not answer. Please try again' })
  const u = r.ok ? await r.json() : null
  if (!u?.id || u.id !== claims.sub || u.is_anonymous) return reply(401, { error: 'Your Venus Work sign-in has expired. Please sign in again' })
  if (!u.email || !u.email_confirmed_at) return reply(403, { error: 'Confirm your email address in Venus Work first' })

  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } }), fail = (what: string, e: any) => { console.error('city-login', what, e?.message ?? ''); return reply(500, { error: 'Venus City could not sign you in. Please try again' }) }
  const { data: p, error } = await db.rpc('login_plan', { p_venus: u.id, p_email: u.email }); if (error || !p) return fail('plan', error)
  if (p.plan === 'waiting') return reply(200, { state: p.locked ? 'locked' : 'waiting' })
  if (p.plan === 'refused') return reply(403, { error: 'This city account must be connected by the city owner' })
  // An owner who uses two-step sign-in must have finished it.
  if (p.is_admin && (u.factors ?? []).some((f: any) => f.status === 'verified') && claims.aal !== 'aal2') return reply(403, { error: 'Finish two-step sign-in in Venus Work first' })

  let id: string = p.user_id, email: string = p.email
  if (p.plan === 'create') {
    const name = String(u.user_metadata?.full_name ?? u.user_metadata?.name ?? '').slice(0, 40), made = await db.auth.admin.createUser({ email: u.email, email_confirm: true, user_metadata: name ? { display_name: name } : {} })
    if (made.error || !made.data.user) return fail('create', made.error); id = made.data.user.id; email = u.email
  }
  if (p.plan === 'claim') { // an older city account with this address: its separate password stops working from now on
    const done = await db.auth.admin.updateUserById(id, { email_confirm: true, password: crypto.randomUUID() + crypto.randomUUID().slice(0, 8) }); if (done.error) return fail('claim', done.error)
  }
  if (p.plan !== 'linked') { const l = await db.from('identity_links').insert({ venus_user_id: u.id, user_id: id }); if (l.error) return fail('link', l.error) }
  // Linking no longer grants coins. A confirmed Venus Work phone may claim the gift once.
  if (u.phone && u.phone_confirmed_at) {
    const claim = await db.rpc('claim_welcome_coins', { p_user: id, p_phone: u.phone, p_venus: u.id })
    if (claim.error) console.error('city-login', 'welcome', claim.error.message ?? '')
  }
  const link = await db.auth.admin.generateLink({ type: 'magiclink', email }), hash = link.data?.properties?.hashed_token
  if (link.error || !hash) return fail('session', link.error)
  return reply(200, { state: 'in', token_hash: hash })
})

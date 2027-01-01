// Claims the 20,000 welcome coins after Venus Work reports a confirmed phone number.
// The browser never chooses the player or the phone: both come from Venus Work, then the database grants once.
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
  if (!u.phone || !u.phone_confirmed_at) return reply(403, { error: 'Verify your phone number to claim 20,000 Venus Coins', status: 'unverified' })

  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
  const { data: link, error: linkError } = await db.from('identity_links').select('user_id').eq('venus_user_id', u.id).maybeSingle()
  if (linkError) { console.error('city-welcome', 'link', linkError.message); return reply(500, { error: 'Venus City could not claim the coins. Please try again' }) }
  if (!link?.user_id) return reply(409, { error: 'Enter Venus City once, then claim the coins' })

  const { data, error } = await db.rpc('claim_welcome_coins', { p_user: link.user_id, p_phone: u.phone, p_venus: u.id })
  if (error || !data) { console.error('city-welcome', 'claim', error?.message ?? ''); return reply(500, { error: 'Venus City could not claim the coins. Please try again' }) }
  return reply(200, data)
})

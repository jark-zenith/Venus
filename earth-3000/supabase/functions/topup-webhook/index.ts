// Paystack calls this after a payment. Credits are issued only when the signature is genuine AND
// Paystack itself confirms the transaction. confirm_topup() issues them once, however often this is called.
import { createClient } from 'npm:@supabase/supabase-js@2'
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0 }

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const secret = Deno.env.get('PAYSTACK_SECRET_KEY')
  if (!secret) return new Response('Payments are not set up', { status: 503 })
  const raw = await req.arrayBuffer(), key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign'])
  if (!same(hex(await crypto.subtle.sign('HMAC', key, raw)), req.headers.get('x-paystack-signature') ?? '')) return new Response('Invalid signature', { status: 401 })
  const event = JSON.parse(new TextDecoder().decode(raw)), reference = String(event?.data?.reference ?? '')
  if (event?.event !== 'charge.success' || !/^VCITY-[0-9a-f]{32}$/.test(reference)) return new Response('Ignored')

  const v = await fetch(`https://api.paystack.co/transaction/verify/${reference}`, { headers: { authorization: `Bearer ${secret}` } }).then((r) => r.json()).catch(() => null)
  const d = v?.data
  if (!v?.status || d?.status !== 'success' || d.reference !== reference) return new Response('Not confirmed yet', { status: 500 })
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data, error } = await admin.rpc('confirm_topup', { p_reference: reference, p_transaction: String(d.id), p_amount_minor: d.amount, p_currency: d.currency, p_mode: d.domain })
  if (error) { console.error(error.message); return new Response('Please retry', { status: 500 }) }
  return new Response(data)
})

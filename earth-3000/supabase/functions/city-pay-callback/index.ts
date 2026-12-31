// Safaricom calls this with the result of an M-Pesa prompt. The secret token in the address proves the call is ours,
// and the database checks the payment, amount and receipt, and issues the credits once however often this is called.
import { createClient } from 'npm:@supabase/supabase-js@2'
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0 }
const ack = () => new Response(JSON.stringify({ ResultCode: 0, ResultDesc: 'Accepted' }), { headers: { 'content-type': 'application/json' } })

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const url = new URL(req.url), secret = Deno.env.get('MPESA_CALLBACK_TOKEN') ?? '', reference = url.searchParams.get('ref') ?? ''
  if (secret.length < 24 || !same(url.searchParams.get('token') ?? '', secret)) return new Response('Forbidden', { status: 403 })
  const cb = (await req.json().catch(() => null))?.Body?.stkCallback
  if (!cb?.CheckoutRequestID || !/^VCITY-[0-9a-f]{32}$/.test(reference)) return ack()
  const item = (n: string) => (Array.isArray(cb.CallbackMetadata?.Item) ? cb.CallbackMetadata.Item : []).find((i: any) => i?.Name === n)?.Value
  const paid = Number(cb.ResultCode) === 0 && cb.ResultCode !== null && cb.ResultCode !== '', amount = Number(item('Amount'))
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data, error } = await db.rpc('finish_mpesa_topup', { p_reference: reference, p_checkout: String(cb.CheckoutRequestID), p_paid: paid, p_receipt: String(item('MpesaReceiptNumber') ?? ''), p_amount_kes: Number.isFinite(amount) ? amount : 0 })
  if (error) { console.error('M-Pesa result not saved', reference, error.message); return new Response('Please retry', { status: 500 }) }
  if (data === 'review' || data === 'unknown') console.error('M-Pesa result needs a look', reference, data)
  return ack()
})

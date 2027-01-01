// Safaricom calls this with the result of an ATIR prompt. It is the only thing that can mark a prompt order as paid.
// The secret token in the address proves the call is ours; the database checks the amount, receipt and once-a-day rule.
import { createClient } from 'npm:@supabase/supabase-js@2'
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0 }
const ack = () => new Response(JSON.stringify({ ResultCode: 0, ResultDesc: 'Accepted' }), { headers: { 'content-type': 'application/json' } })

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const url = new URL(req.url), secret = Deno.env.get('ATIR_MPESA_CALLBACK_TOKEN') ?? '', reference = url.searchParams.get('ref') ?? ''
  if (secret.length < 24 || !same(url.searchParams.get('token') ?? '', secret)) return new Response('Forbidden', { status: 403 })
  const cb = (await req.json().catch(() => null))?.Body?.stkCallback
  if (!cb?.CheckoutRequestID || !/^ATIR-[0-9a-f]{32}$/.test(reference)) return ack()
  const item = (n: string) => (Array.isArray(cb.CallbackMetadata?.Item) ? cb.CallbackMetadata.Item : []).find((i: any) => i?.Name === n)?.Value
  const paid = Number(cb.ResultCode) === 0 && cb.ResultCode !== null && cb.ResultCode !== '', amount = Number(item('Amount'))
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data, error } = await db.rpc('atir_finish', { p_reference: reference, p_checkout: String(cb.CheckoutRequestID), p_paid: paid, p_receipt: String(item('MpesaReceiptNumber') ?? ''), p_amount_kes: Number.isFinite(amount) ? amount : 0 })
  if (error) { console.error('ATIR result not saved', reference, error.message); return new Response('Please retry', { status: 500 }) }
  if (data === 'review' || data === 'unknown') console.error('ATIR result needs a look', reference, data)
  return ack()
})

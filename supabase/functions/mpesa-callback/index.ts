// Receives Safaricom's result. Protected by a secret token in the URL, idempotent, and checks the amount.
import { createClient } from "jsr:@supabase/supabase-js@2";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { queryStkPush, timingSafeEqual } from "../_shared/mpesa.ts";
import { applyMpesaCallback, markMpesaAwaitingConfirmation, type StkCallback } from "../_shared/mpesa-apply.ts";

const ack = () => new Response(JSON.stringify({ ResultCode: 0, ResultDesc: "Accepted" }), { headers: { "Content-Type": "application/json" } });

async function cacheUsdKesRate(admin: SupabaseClient, paidAt: string) {
  try {
    const transactionDate = new Date(paidAt).toISOString().slice(0, 10);
    const response = await fetch(`https://api.frankfurter.dev/v2/rates?base=USD&quotes=KES&date=${transactionDate}`);
    if (!response.ok) throw new Error(`FX provider returned ${response.status}`);
    const payload = await response.json();
    const row = Array.isArray(payload) ? payload[0] : payload;
    const rate = Number(row?.rate);
    const fxDate = String(row?.date ?? transactionDate).slice(0, 10);
    if (!Number.isFinite(rate) || rate <= 0) throw new Error('FX provider returned an invalid USD/KES rate');
    const { error } = await admin.from('admin_finance_fx_rates').upsert({
      fx_date: fxDate, usd_kes_rate: rate, provider: 'frankfurter', fetched_at: new Date().toISOString(),
    }, { onConflict: 'fx_date' });
    if (error) throw error;
    return { rate, date: fxDate };
  } catch (error) {
    console.error('Could not cache transaction-date USD/KES rate', error);
    return null;
  }
}

function callbackAmount(cb: StkCallback) {
  const value = (cb.CallbackMetadata?.Item ?? []).find((item) => item.Name === "Amount")?.Value;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}

function callbackReceipt(cb: StkCallback) {
  const value = (cb.CallbackMetadata?.Item ?? []).find((item) => item.Name === "MpesaReceiptNumber")?.Value;
  return value == null ? null : String(value);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const expected = Deno.env.get("MPESA_CALLBACK_TOKEN") ?? "";
  if (!expected || !timingSafeEqual(token, expected)) return new Response("Forbidden", { status: 403 });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = await req.json(); } catch {
    await admin.from("mpesa_callbacks").insert({ checkout_request_id: null, payload: { parse_error: true } });
    return ack();
  }
  const cb = body?.Body?.stkCallback as StkCallback | undefined;
  await admin.from("mpesa_callbacks").insert({ checkout_request_id: cb?.CheckoutRequestID ?? null, payload: body });
  if (!cb?.CheckoutRequestID) return ack();

  const checkoutRequestId = String(cb.CheckoutRequestID);
  const { error: queueError } = await admin.from("mpesa_confirmation_queue").upsert({
    checkout_request_id: checkoutRequestId,
    result_code: cb.ResultCode ?? null,
    amount_kes: cb.ResultCode === 0 ? callbackAmount(cb) : null,
    receipt: cb.ResultCode === 0 ? callbackReceipt(cb) : null,
    result_desc: String(cb.ResultDesc ?? "").slice(0, 180),
    payload: body,
    status: "awaiting_confirmation",
    updated_at: new Date().toISOString(),
  }, { onConflict: "checkout_request_id" });
  if (queueError) {
    console.error("Could not persist M-Pesa confirmation queue row", queueError);
    return new Response("Temporary processing failure", { status: 500 });
  }

  const pendingLookups = await Promise.all([
    admin.from("payments").select("id,status").eq("checkout_request_id", checkoutRequestId).maybeSingle(),
    admin.from("service_quote_payment_attempts").select("id,status").eq("checkout_request_id", checkoutRequestId).maybeSingle(),
    admin.from("movie_shop_payment_attempts").select("id,status").eq("checkout_request_id", checkoutRequestId).maybeSingle(),
    admin.from("shop_payment_attempts").select("id,status").eq("checkout_request_id", checkoutRequestId).maybeSingle(),
    admin.from("host_meeting_payment_intents").select("id,status").eq("checkout_request_id", checkoutRequestId).maybeSingle(),
  ]);
  if (pendingLookups.some((result) => result.error)) {
    console.error("Could not match M-Pesa CheckoutRequestID to a saved payment");
    return new Response("Temporary processing failure", { status: 500 });
  }
  const matchedPayment = pendingLookups.some((result) => result.data);
  if (!matchedPayment) return ack();

  if (cb.ResultCode === 0) {
    try {
      const queried = await queryStkPush(checkoutRequestId);
      if (!queried.confirmed) {
        console.error("Daraja STK Query did not confirm callback", queried.resultCode, queried.resultDesc);
        await markMpesaAwaitingConfirmation(admin, checkoutRequestId);
        await admin.from("mpesa_confirmation_queue").update({
          status: "awaiting_confirmation",
          last_error: String(queried.resultDesc ?? queried.resultCode ?? "not_confirmed").slice(0, 180),
          next_attempt_at: new Date(Date.now() + 60_000).toISOString(),
          updated_at: new Date().toISOString(),
        }).eq("checkout_request_id", checkoutRequestId);
        return ack();
      }
    } catch (error) {
      console.error("Daraja STK Query failed", error instanceof Error ? error.message : "unknown");
      await markMpesaAwaitingConfirmation(admin, checkoutRequestId);
      await admin.from("mpesa_confirmation_queue").update({
        status: "awaiting_confirmation",
        last_error: error instanceof Error ? error.message.slice(0, 180) : "query_failed",
        next_attempt_at: new Date(Date.now() + 60_000).toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("checkout_request_id", checkoutRequestId);
      return ack();
    }
    await cacheUsdKesRate(admin, new Date().toISOString());
  }

  try {
    await applyMpesaCallback(admin, cb);
  } catch (error) {
    console.error("Could not apply M-Pesa callback", error instanceof Error ? error.message : "unknown");
    await admin.from("mpesa_confirmation_queue").update({
      status: "awaiting_confirmation",
      last_error: error instanceof Error ? error.message.slice(0, 180) : "apply_failed",
      next_attempt_at: new Date(Date.now() + 60_000).toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("checkout_request_id", checkoutRequestId);
    return ack();
  }
  await admin.from("mpesa_confirmation_queue").update({
    status: cb.ResultCode === 0 ? "applied" : "failed",
    updated_at: new Date().toISOString(),
  }).eq("checkout_request_id", checkoutRequestId);
  return ack();
});

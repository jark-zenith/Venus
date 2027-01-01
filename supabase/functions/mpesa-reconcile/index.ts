// Confirms queued M-Pesa callbacks with Daraja and applies paid updates idempotently.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { queryStkPush, timingSafeEqual } from "../_shared/mpesa.ts";
import {
  applyMpesaCallback,
  expireMpesaConfirmation,
  markMpesaAwaitingConfirmation,
  MPESA_CONFIRMATION_MAX_AGE_MS,
  nextReconcileDelayMs,
  type StkCallback,
} from "../_shared/mpesa-apply.ts";

function authorized(req: Request) {
  const expected = Deno.env.get("MPESA_RECONCILE_TOKEN") ?? Deno.env.get("MPESA_CALLBACK_TOKEN") ?? "";
  const header = req.headers.get("authorization") ?? "";
  const bearer = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  const query = new URL(req.url).searchParams.get("token") ?? "";
  return Boolean(expected) && (timingSafeEqual(bearer, expected) || timingSafeEqual(query, expected));
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!authorized(req)) return new Response("Forbidden", { status: 403 });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const now = Date.now();
  const { data: rows, error } = await admin.from("mpesa_confirmation_queue")
    .select("checkout_request_id,payload,attempt_count,created_at,result_code")
    .eq("status", "awaiting_confirmation")
    .lte("next_attempt_at", new Date(now).toISOString())
    .order("next_attempt_at", { ascending: true })
    .limit(25);
  if (error) return new Response("Temporary processing failure", { status: 500 });

  let applied = 0;
  let deferred = 0;
  let expired = 0;
  for (const row of rows ?? []) {
    const createdAt = Date.parse(String(row.created_at ?? ""));
    if (Number.isFinite(createdAt) && now - createdAt > MPESA_CONFIRMATION_MAX_AGE_MS) {
      try {
        await expireMpesaConfirmation(admin, String(row.checkout_request_id));
        expired += 1;
      } catch (expireError) {
        console.error("Could not expire M-Pesa confirmation", expireError instanceof Error ? expireError.message : "unknown");
      }
      continue;
    }

    const cb = (row.payload?.Body?.stkCallback ?? null) as StkCallback | null;
    if (!cb?.CheckoutRequestID) {
      await admin.from("mpesa_confirmation_queue").update({
        status: "review_required",
        last_error: "Queued callback payload is missing CheckoutRequestID",
        updated_at: new Date().toISOString(),
      }).eq("checkout_request_id", row.checkout_request_id);
      continue;
    }

    if (cb.ResultCode === 0) {
      try {
        const queried = await queryStkPush(String(cb.CheckoutRequestID));
        if (!queried.confirmed) {
          const attempt = Number(row.attempt_count ?? 0) + 1;
          await markMpesaAwaitingConfirmation(admin, String(cb.CheckoutRequestID));
          await admin.from("mpesa_confirmation_queue").update({
            attempt_count: attempt,
            last_error: String(queried.resultDesc ?? queried.resultCode ?? "not_confirmed").slice(0, 180),
            next_attempt_at: new Date(now + nextReconcileDelayMs(attempt)).toISOString(),
            updated_at: new Date().toISOString(),
          }).eq("checkout_request_id", row.checkout_request_id).eq("status", "awaiting_confirmation");
          deferred += 1;
          continue;
        }
      } catch (queryError) {
        const attempt = Number(row.attempt_count ?? 0) + 1;
        await admin.from("mpesa_confirmation_queue").update({
          attempt_count: attempt,
          last_error: queryError instanceof Error ? queryError.message.slice(0, 180) : "query_failed",
          next_attempt_at: new Date(now + nextReconcileDelayMs(attempt)).toISOString(),
          updated_at: new Date().toISOString(),
        }).eq("checkout_request_id", row.checkout_request_id).eq("status", "awaiting_confirmation");
        deferred += 1;
        continue;
      }
    }

    try {
      await applyMpesaCallback(admin, cb);
    } catch (applyError) {
      const attempt = Number(row.attempt_count ?? 0) + 1;
      await admin.from("mpesa_confirmation_queue").update({
        status: "awaiting_confirmation",
        attempt_count: attempt,
        last_error: applyError instanceof Error ? applyError.message.slice(0, 180) : "apply_failed",
        next_attempt_at: new Date(now + nextReconcileDelayMs(attempt)).toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("checkout_request_id", row.checkout_request_id).eq("status", "awaiting_confirmation");
      deferred += 1;
      continue;
    }
    await admin.from("mpesa_confirmation_queue").update({
      status: cb.ResultCode === 0 ? "applied" : "failed",
      updated_at: new Date().toISOString(),
    }).eq("checkout_request_id", row.checkout_request_id);
    applied += 1;
  }

  return new Response(JSON.stringify({ ok: true, applied, deferred, expired }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
});

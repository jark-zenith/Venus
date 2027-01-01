// Admin-only: asks Daraja for the real status of a pending payment and, when a
// saved success callback is waiting, applies that payment after confirmation.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import { hasAal2 } from "../_shared/jwt-aal.js";
import { queryStkPush } from "../_shared/mpesa.ts";
import { applyMpesaCallback, type StkCallback } from "../_shared/mpesa-apply.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user || user.is_anonymous) return json(req, { error: "unauthorized" }, 401);
  if (!hasAal2(req)) return json(req, { error: "mfa_required" }, 403);
  const { data: access, error: accessError } = await userClient.rpc("my_staff_access");
  if (accessError) return json(req, { error: "access_check_failed" }, 500);
  const canReconcile = access?.is_owner === true || (Array.isArray(access?.permissions) && access.permissions.includes("finance.view"));
  if (!canReconcile) return json(req, { error: "forbidden" }, 403);

  const { payment_id } = await req.json().catch(() => ({}));
  const paymentId = String(payment_id ?? "");
  if (!paymentId) return json(req, { error: "payment_id_required" }, 400);
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let pay: { id: string; checkout_request_id: string | null; status: string; payment_type: string } | null = null;
  const contract = await admin.from("payments").select("id,checkout_request_id,status").eq("id", paymentId).maybeSingle();
  if (contract.data) pay = { ...contract.data, payment_type: "contract" };
  if (!pay) {
    const quote = await admin.from("service_quote_payment_attempts").select("id,checkout_request_id,status").eq("id", paymentId).maybeSingle();
    if (quote.data) pay = { ...quote.data, payment_type: "service_quote" };
  }
  if (!pay) {
    const movie = await admin.from("movie_shop_payment_attempts").select("id,checkout_request_id,status").eq("id", paymentId).maybeSingle();
    if (movie.data) pay = { ...movie.data, payment_type: "movie_shop" };
  }
  if (!pay) {
    const shop = await admin.from("shop_payment_attempts").select("id,checkout_request_id,status").eq("id", paymentId).maybeSingle();
    if (shop.data) pay = { ...shop.data, payment_type: "shop" };
  }
  if (!pay) {
    const meeting = await admin.from("host_meeting_payment_intents").select("id,checkout_request_id,status").eq("id", paymentId).maybeSingle();
    if (meeting.data) pay = { ...meeting.data, payment_type: "meeting" };
  }
  if (!pay?.checkout_request_id) return json(req, { error: "not_found_or_no_stk_request" }, 404);

  const queried = await queryStkPush(pay.checkout_request_id);
  await admin.from("audit_log").insert({ actor_id: user.id, action: "MPESA_QUERY", entity: pay.payment_type, entity_id: pay.id, meta: { ResultCode: queried.resultCode, ResultDesc: queried.resultDesc } });

  if (queried.confirmed) {
    const { data: queued } = await admin.from("mpesa_confirmation_queue")
      .select("payload,status").eq("checkout_request_id", pay.checkout_request_id).maybeSingle();
    const cb = (queued?.payload?.Body?.stkCallback ?? null) as StkCallback | null;
    if (cb?.CheckoutRequestID && cb.ResultCode === 0) {
      try {
        await applyMpesaCallback(admin, cb);
        await admin.from("mpesa_confirmation_queue").update({
          status: "applied",
          updated_at: new Date().toISOString(),
        }).eq("checkout_request_id", pay.checkout_request_id);
      } catch (applyError) {
        console.error("Could not apply confirmed M-Pesa callback", applyError instanceof Error ? applyError.message : "unknown");
      }
    }
  }

  const refreshed = pay.payment_type === "contract"
    ? await admin.from("payments").select("status").eq("id", pay.id).maybeSingle()
    : pay.payment_type === "service_quote"
    ? await admin.from("service_quote_payment_attempts").select("status").eq("id", pay.id).maybeSingle()
    : pay.payment_type === "movie_shop"
    ? await admin.from("movie_shop_payment_attempts").select("status").eq("id", pay.id).maybeSingle()
    : pay.payment_type === "shop"
    ? await admin.from("shop_payment_attempts").select("status").eq("id", pay.id).maybeSingle()
    : await admin.from("host_meeting_payment_intents").select("status").eq("id", pay.id).maybeSingle();

  return json(req, {
    payment_type: pay.payment_type,
    payment_status: refreshed.data?.status ?? pay.status,
    result_code: queried.resultCode,
    result_desc: queried.resultDesc,
  });
});

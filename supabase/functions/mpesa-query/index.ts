// Admin-only: asks Daraja for the real status of a pending payment (use when a callback never arrived).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import { hasAal2 } from "../_shared/jwt-aal.js";
import { accessToken, BASE, password, timestamp } from "../_shared/mpesa.ts";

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
    const meeting = await admin.from("host_meeting_payment_intents").select("id,checkout_request_id,status").eq("id", paymentId).maybeSingle();
    if (meeting.data) pay = { ...meeting.data, payment_type: "meeting" };
  }
  if (!pay?.checkout_request_id) return json(req, { error: "not_found_or_no_stk_request" }, 404);

  const shortcode = Deno.env.get("MPESA_SHORTCODE")!;
  const ts = timestamp();
  const res = await fetch(`${BASE}/mpesa/stkpushquery/v1/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ BusinessShortCode: shortcode, Password: password(shortcode, Deno.env.get("MPESA_PASSKEY")!, ts), Timestamp: ts, CheckoutRequestID: pay.checkout_request_id }),
  });
  const d = await res.json();
  // A successful query confirms the result code only; the receipt number still arrives via the callback.
  await admin.from("audit_log").insert({ actor_id: user.id, action: "MPESA_QUERY", entity: pay.payment_type, entity_id: pay.id, meta: { ResultCode: d.ResultCode, ResultDesc: d.ResultDesc } });
  return json(req, { payment_type: pay.payment_type, payment_status: pay.status, result_code: d.ResultCode ?? null, result_desc: d.ResultDesc ?? d.errorMessage ?? null });
});

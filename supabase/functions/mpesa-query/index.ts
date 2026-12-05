// Admin-only: asks Daraja for the real status of a pending payment (use when a callback never arrived).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import { accessToken, BASE, password, timestamp } from "../_shared/mpesa.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json(req, { error: "unauthorized" }, 401);
  const { data: adminRow } = await userClient.from("admin_users").select("user_id").eq("user_id", user.id).maybeSingle();
  if (!adminRow) return json(req, { error: "forbidden" }, 403);

  const { payment_id } = await req.json().catch(() => ({}));
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: pay } = await admin.from("payments").select("id,checkout_request_id,status").eq("id", String(payment_id ?? "")).maybeSingle();
  if (!pay?.checkout_request_id) return json(req, { error: "not_found" }, 404);

  const shortcode = Deno.env.get("MPESA_SHORTCODE")!;
  const ts = timestamp();
  const res = await fetch(`${BASE}/mpesa/stkpushquery/v1/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ BusinessShortCode: shortcode, Password: password(shortcode, Deno.env.get("MPESA_PASSKEY")!, ts), Timestamp: ts, CheckoutRequestID: pay.checkout_request_id }),
  });
  const d = await res.json();
  // A successful query confirms the result code only; the receipt number still arrives via the callback.
  await admin.from("audit_log").insert({ actor_id: user.id, action: "MPESA_QUERY", entity: "payments", entity_id: pay.id, meta: { ResultCode: d.ResultCode, ResultDesc: d.ResultDesc } });
  return json(req, { result_code: d.ResultCode ?? null, result_desc: d.ResultDesc ?? d.errorMessage ?? null });
});

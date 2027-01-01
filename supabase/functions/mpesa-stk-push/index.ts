// Starts an M-Pesa STK push for a contract. The amount always comes from the database, never from the browser.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import { MpesaError, normalizeMsisdn, startBuyGoodsStkPush } from "../_shared/mpesa.ts";
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json(req, { error: "unauthorized" }, 401);
  let body: { contract_id?: string; phone?: string };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const contractId = String(body.contract_id ?? "");
  const phone = normalizeMsisdn(String(body.phone ?? ""));
  if (!/^[0-9a-f-]{36}$/i.test(contractId) || !phone) return json(req, { error: "invalid_request" }, 400);
  const { data: contract } = await userClient.from("contracts").select("id,client_id,amount_kes,status").eq("id", contractId).maybeSingle();
  if (!contract || contract.client_id !== user.id || !["pending", "active"].includes(contract.status)) return json(req, { error: "not_allowed" }, 403);
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: providerSetting } = await admin.from("payment_provider_settings").select("enabled").eq("provider", "mpesa").maybeSingle();
  if (providerSetting?.enabled !== true) return json(req, { error: "mpesa_provider_disabled" }, 503);
  const { data: awaiting } = await admin.from("payments").select("id").eq("contract_id", contractId).eq("status", "awaiting_confirmation").limit(1);
  if (awaiting?.length) return json(req, { status: "awaiting_confirmation", payment_id: awaiting[0].id, message: "We've received your M-Pesa payment and are confirming it. No need to pay again." }, 202);
  const { data: review } = await admin.from("payments").select("id").eq("contract_id", contractId).eq("status", "review_required").limit(1);
  if (review?.length) return json(req, { error: "payment_review_required", message: "This payment needs manual review. Contact Venus before trying again." }, 409);
  const since = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const { data: inflight } = await admin.from("payments").select("id").eq("contract_id", contractId).in("status", ["initiated", "pending", "awaiting_confirmation"]).gte("created_at", since).limit(1);
  if (inflight?.length) return json(req, { error: "payment_in_progress" }, 429);
  const { data: pay, error: insertError } = await admin.from("payments").insert({ contract_id: contractId, payer_id: user.id, amount_kes: contract.amount_kes, phone_last4: phone.slice(-4) }).select("id").single();
  if (insertError || !pay) return json(req, { error: "server_error" }, 500);
  try {
    const stk = await startBuyGoodsStkPush({ amountKes: Number(contract.amount_kes), phone, accountReference: `VEN${pay.id.slice(0, 9)}`, transactionDesc: "VENUS PAY" });
    const { error: updateError } = await admin.from("payments").update({ status: "pending", merchant_request_id: stk.merchantRequestId, checkout_request_id: stk.checkoutRequestId }).eq("id", pay.id);
    if (updateError) throw new Error("Could not save the Daraja payment request.");
    return json(req, { payment_id: pay.id, message: stk.customerMessage });
  } catch (error) {
    const message = error instanceof MpesaError ? error.message : "M-Pesa could not start the payment. Please try again.";
    const status = error instanceof MpesaError ? error.status : 502;
    const issues = error instanceof MpesaError ? error.issues : [];
    await admin.from("payments").update({ status: "failed", result_desc: (issues.length ? issues.join("; ") : message).slice(0, 200) }).eq("id", pay.id);
    return json(req, issues.length ? { error: "daraja_configuration_incomplete", issues } : { error: "mpesa_initialization_failed", message }, status);
  }
});

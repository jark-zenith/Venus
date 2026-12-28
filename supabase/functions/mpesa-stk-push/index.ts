// Starts an M-Pesa STK push for a contract. The amount always comes from the database, never from the browser.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import { accessToken, BASE, normalizeMsisdn, password, timestamp } from "../_shared/mpesa.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json(req, { error: "unauthorized" }, 401);

  let body: { contract_id?: string; phone?: string };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const contractId = String(body.contract_id ?? "");
  const phone = normalizeMsisdn(String(body.phone ?? ""));
  if (!/^[0-9a-f-]{36}$/i.test(contractId) || !phone) return json(req, { error: "invalid_request" }, 400);

  // Row Level Security means a user can only read their own contracts here.
  const { data: contract } = await userClient.from("contracts")
    .select("id,client_id,amount_kes,status").eq("id", contractId).maybeSingle();
  if (!contract || contract.client_id !== user.id || !["pending", "active"].includes(contract.status)) {
    return json(req, { error: "not_allowed" }, 403);
  }

  if (Deno.env.get("MPESA_ENV") !== "production" || Deno.env.get("MPESA_TRANSACTION_TYPE") !== "CustomerBuyGoodsOnline") {
    return json(req, { error: "daraja_buy_goods_not_configured" }, 503);
  }
  const shortcode = Deno.env.get("MPESA_SHORTCODE") ?? "";
  if (!shortcode || (Deno.env.get("MPESA_PARTYB") ?? "") !== shortcode || !Deno.env.get("MPESA_PASSKEY")
    || !Deno.env.get("MPESA_CONSUMER_KEY") || !Deno.env.get("MPESA_CONSUMER_SECRET")
    || !Deno.env.get("MPESA_CALLBACK_URL") || !Deno.env.get("MPESA_CALLBACK_TOKEN")) {
    return json(req, { error: "daraja_till_configuration_incomplete" }, 503);
  }
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: providerSetting } = await admin.from("payment_provider_settings").select("enabled").eq("provider", "mpesa").maybeSingle();
  if (providerSetting?.enabled !== true) return json(req, { error: "mpesa_provider_disabled" }, 503);
  const since = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const { data: inflight } = await admin.from("payments").select("id").eq("contract_id", contractId)
    .in("status", ["initiated", "pending"]).gte("created_at", since).limit(1);
  if (inflight?.length) return json(req, { error: "payment_in_progress" }, 429);

  const { data: pay, error: insertError } = await admin.from("payments").insert({
    contract_id: contractId, payer_id: user.id, amount_kes: contract.amount_kes, phone_last4: phone.slice(-4),
  }).select("id").single();
  if (insertError || !pay) return json(req, { error: "server_error" }, 500);

  try {
    const ts = timestamp();
    const callback = `${Deno.env.get("MPESA_CALLBACK_URL")}?token=${Deno.env.get("MPESA_CALLBACK_TOKEN")}`;
    const res = await fetch(`${BASE}/mpesa/stkpush/v1/processrequest`, {
      method: "POST",
      headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        BusinessShortCode: shortcode,
        Password: password(shortcode, Deno.env.get("MPESA_PASSKEY")!, ts),
        Timestamp: ts,
        TransactionType: "CustomerBuyGoodsOnline",
        Amount: contract.amount_kes,
        PartyA: phone,
        PartyB: shortcode,
        PhoneNumber: phone,
        CallBackURL: callback,
        AccountReference: `VENUS-${pay.id.slice(0, 8)}`,
        TransactionDesc: "Venus contract payment",
      }),
    });
    const d = await res.json();
    if (!res.ok || d.ResponseCode !== "0") {
      await admin.from("payments").update({ status: "failed", result_desc: String(d.errorMessage ?? d.ResponseDescription ?? "rejected").slice(0, 200) }).eq("id", pay.id);
      return json(req, { error: "mpesa_rejected" }, 502);
    }
    await admin.from("payments").update({ status: "pending", merchant_request_id: d.MerchantRequestID, checkout_request_id: d.CheckoutRequestID }).eq("id", pay.id);
    return json(req, { payment_id: pay.id, message: "Check your phone and enter your M-Pesa PIN." });
  } catch (e) {
    console.error("stk-push failed", e);
    await admin.from("payments").update({ status: "failed", result_desc: "internal error" }).eq("id", pay.id);
    return json(req, { error: "server_error" }, 500);
  }
});

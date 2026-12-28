import { corsHeaders, json, paystackTestSecret, serviceClient, sha256, siteOrigin } from "../_shared/quote-payments.ts";
import { accessToken, BASE, normalizeMsisdn, password, timestamp } from "../_shared/mpesa.ts";

function pendingResponse(installment: {
  amount_kes: number;
  percentage: number;
  stage: string;
  authorization_url: string | null;
}) {
  return {
    status: "pending",
    authorization_url: installment.authorization_url,
    amount_kes: installment.amount_kes,
    percentage: installment.percentage,
    stage: installment.stage,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  let body: { token?: string; provider?: string; phone?: string };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const token = String(body.token ?? "");
  const provider = body.provider === "mpesa" ? "mpesa" : "paystack";
  if (token.length < 32 || token.length > 128) return json(req, { error: "invalid_payment_link" }, 400);

  const admin = serviceClient();
  const tokenHash = await sha256(token);
  const { data: installment, error } = await admin.from("service_quote_installments")
    .select("id,service_quote_id,stage,percentage,amount_kes,status,token_hash,token_expires_at,paystack_reference,authorization_url")
    .eq("token_hash", tokenHash).maybeSingle();
  if (error || !installment) return json(req, { error: "invalid_or_expired_payment_link" }, 404);
  if (!installment.token_expires_at || new Date(installment.token_expires_at).getTime() <= Date.now()) {
    return json(req, { error: "payment_link_expired" }, 410);
  }
  if (installment.status === "paid") return json(req, { status: "paid", message: "This installment has already been paid." });
  if (installment.status === "review_required") return json(req, { error: "payment_review_required" }, 409);

  if (installment.status === "pending") {
    if (installment.authorization_url) return json(req, { ...pendingResponse(installment), provider: "paystack" });
    if (installment.paystack_reference) {
      const { data: activeAttempt, error: attemptError } = await admin.from("service_quote_payment_attempts")
        .select("reference,provider,authorization_url,status,checkout_request_id,phone_last4")
        .eq("installment_id", installment.id).eq("reference", installment.paystack_reference).maybeSingle();
      if (attemptError) return json(req, { error: "could_not_check_payment_attempt" }, 500);
      if (activeAttempt?.provider === "mpesa" && activeAttempt.status === "pending") {
        return json(req, { status: "pending", provider: "mpesa", reference: activeAttempt.reference,
          amount_kes: installment.amount_kes, percentage: installment.percentage, stage: installment.stage,
          phone_last4: activeAttempt.phone_last4, message: "An M-Pesa prompt is already active. Check payment status before starting another." }, 202);
      }
      if (activeAttempt?.authorization_url && activeAttempt.status === "pending") {
        const { error: repairError } = await admin.from("service_quote_installments")
          .update({ authorization_url: activeAttempt.authorization_url })
          .eq("id", installment.id).eq("status", "pending").eq("paystack_reference", activeAttempt.reference);
        if (repairError) return json(req, { error: "could_not_restore_checkout_link" }, 500);
        return json(req, { ...pendingResponse({ ...installment, authorization_url: activeAttempt.authorization_url }), provider: "paystack", reference: activeAttempt.reference });
      }
    }
    return json(req, { error: "checkout_initializing", message: "A checkout is already being prepared. Retry shortly." }, 409);
  }

  if (!["link_issued", "failed"].includes(installment.status)) {
    return json(req, { error: "milestone_not_payable" }, 409);
  }

  const { data: quote } = await admin.from("service_quotes")
    .select("id,quote_request_id,status").eq("id", installment.service_quote_id).maybeSingle();
  if (!quote || quote.status === "cancelled") return json(req, { error: "quote_not_payable" }, 409);
  const { data: request } = await admin.from("quote_requests")
    .select("id,name,email,service,status").eq("id", quote.quote_request_id).maybeSingle();
  if (!request || request.status !== "won") return json(req, { error: "quote_not_accepted" }, 409);

  const { data: providerSetting, error: providerError } = await admin.from("payment_provider_settings")
    .select("enabled").eq("provider", provider).maybeSingle();
  if (providerError) return json(req, { error: "could_not_check_payment_provider" }, 500);
  if (providerSetting?.enabled !== true) return json(req, { error: "payment_provider_disabled" }, 503);
  const phone = provider === "mpesa" ? normalizeMsisdn(String(body.phone ?? "")) : null;
  if (provider === "mpesa" && !phone) return json(req, { error: "invalid_mpesa_phone" }, 400);
  if (provider === "mpesa" && installment.amount_kes > 250000) return json(req, { error: "mpesa_transaction_limit_exceeded", message: "This milestone exceeds the KSh 250,000 M-Pesa per-transaction limit. Choose Paystack or contact Venus to arrange an approved split." }, 400);
  if (provider === "mpesa" && (Deno.env.get("MPESA_ENV") !== "production" || Deno.env.get("MPESA_TRANSACTION_TYPE") !== "CustomerBuyGoodsOnline")) {
    return json(req, { error: "mpesa_buy_goods_not_configured" }, 503);
  }
  if (provider === "mpesa" && (!Deno.env.get("MPESA_SHORTCODE") || Deno.env.get("MPESA_PARTYB") !== Deno.env.get("MPESA_SHORTCODE")
    || !Deno.env.get("MPESA_PASSKEY") || !Deno.env.get("MPESA_CALLBACK_URL") || !Deno.env.get("MPESA_CALLBACK_TOKEN")
    || !Deno.env.get("MPESA_CONSUMER_KEY") || !Deno.env.get("MPESA_CONSUMER_SECRET"))) {
    return json(req, { error: "mpesa_configuration_incomplete" }, 503);
  }
  const secret = provider === "paystack" ? paystackTestSecret() : null;
  if (provider === "paystack" && !secret) return json(req, { error: "paystack_test_mode_not_configured" }, 503);

  // Atomically claim this installment before contacting Paystack. Only one
  // concurrent request can move it from link_issued/failed to pending.
  const reference = "VENUSQ-" + crypto.randomUUID().replace(/-/g, "");
  const { data: claimed, error: claimError } = await admin.from("service_quote_installments")
    .update({ status: "pending", paystack_reference: reference, authorization_url: null })
    .eq("id", installment.id).eq("token_hash", tokenHash)
    .in("status", ["link_issued", "failed"])
    .select("id,stage,percentage,amount_kes").maybeSingle();
  if (claimError) return json(req, { error: "could_not_reserve_checkout" }, 500);
  if (!claimed) {
    const { data: latest, error: latestError } = await admin.from("service_quote_installments")
      .select("status,stage,percentage,amount_kes,authorization_url")
      .eq("id", installment.id).maybeSingle();
    if (latestError) return json(req, { error: "could_not_check_checkout_state" }, 500);
    if (latest?.status === "paid") return json(req, { status: "paid", message: "This installment has already been paid." });
    if (latest?.status === "pending" && latest.authorization_url) return json(req, pendingResponse(latest));
    return json(req, { error: "checkout_initializing", message: "A checkout is already being prepared. Retry shortly." }, 409);
  }

  const { error: attemptInsertError } = await admin.from("service_quote_payment_attempts").insert({
    installment_id: claimed.id,
    provider,
    reference,
    amount_kes: claimed.amount_kes,
    currency: "KES",
    status: "pending",
  });
  if (attemptInsertError) {
    await admin.from("service_quote_installments").update({
      status: "failed",
      paystack_reference: null,
      authorization_url: null,
    }).eq("id", claimed.id).eq("paystack_reference", reference);
    return json(req, { error: "could_not_create_payment_attempt" }, 500);
  }

  if (provider === "mpesa") {
    try {
      const shortcode = Deno.env.get("MPESA_SHORTCODE")!;
      const partyB = Deno.env.get("MPESA_PARTYB")!;
      const passkey = Deno.env.get("MPESA_PASSKEY")!;
      const ts = timestamp();
      const callbackUrl = `${Deno.env.get("MPESA_CALLBACK_URL")!}?token=${encodeURIComponent(Deno.env.get("MPESA_CALLBACK_TOKEN")!)}`;
      const response = await fetch(`${BASE}/mpesa/stkpush/v1/processrequest`, {
        method: "POST",
        headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          BusinessShortCode: shortcode, Password: password(shortcode, passkey, ts), Timestamp: ts,
          TransactionType: "CustomerBuyGoodsOnline", Amount: claimed.amount_kes,
          PartyA: phone, PartyB: partyB, PhoneNumber: phone, CallBackURL: callbackUrl,
          AccountReference: reference.slice(0, 12), TransactionDesc: `Venus ${claimed.stage} milestone`,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.ResponseCode !== "0" || !payload.CheckoutRequestID) {
        throw new Error(String(payload.errorMessage ?? payload.ResponseDescription ?? "Daraja could not start the STK prompt.").slice(0, 200));
      }
      const { error: attemptUpdateError } = await admin.from("service_quote_payment_attempts").update({
        checkout_request_id: payload.CheckoutRequestID, merchant_request_id: payload.MerchantRequestID ?? null,
        phone_last4: phone!.slice(-4), gateway_response: "M-Pesa STK prompt sent",
      }).eq("reference", reference).eq("status", "pending");
      if (attemptUpdateError) throw new Error("Could not save the M-Pesa payment request.");
      return json(req, { status: "pending", provider: "mpesa", reference, amount_kes: claimed.amount_kes,
        percentage: claimed.percentage, stage: claimed.stage, message: "M-Pesa prompt sent. Enter your PIN on your phone; Venus will confirm the payment automatically." }, 202);
    } catch (error) {
      const message = String(error instanceof Error ? error.message : "M-Pesa initialization failed").slice(0, 200);
      await admin.from("service_quote_payment_attempts").update({ status: "failed", gateway_response: message }).eq("reference", reference);
      await admin.from("service_quote_installments").update({ status: "failed" }).eq("id", claimed.id).eq("paystack_reference", reference);
      return json(req, { error: "mpesa_initialization_failed", message }, 502);
    }
  }

  const callbackUrl = siteOrigin() + "/pages/quote-payment?token=" + encodeURIComponent(token);
  let payload: Record<string, any> = {};
  try {
    const response = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: request.email,
        amount: claimed.amount_kes * 100,
        currency: "KES",
        reference,
        callback_url: callbackUrl,
        metadata: {
          service_quote_id: quote.id,
          quote_request_id: request.id,
          installment_id: claimed.id,
          milestone: claimed.stage,
          percentage: claimed.percentage,
          custom_fields: [
            { display_name: "Venus service", variable_name: "venus_service", value: request.service },
            { display_name: "Payment milestone", variable_name: "milestone", value: claimed.stage },
          ],
        },
      }),
    });
    payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.status || !payload.data?.authorization_url || payload.data?.reference !== reference) {
      const message = String(payload.message ?? "Initialization failed").slice(0, 200);
      const { error: attemptError } = await admin.from("service_quote_payment_attempts")
        .update({ status: "failed", gateway_response: message }).eq("reference", reference);
      const { error: installmentError } = await admin.from("service_quote_installments")
        .update({ status: "failed" }).eq("id", claimed.id).eq("paystack_reference", reference);
      if (attemptError || installmentError) return json(req, { error: "could_not_record_initialization_failure" }, 500);
      return json(req, { error: "paystack_initialization_failed" }, 502);
    }
  } catch (error) {
    const message = String(error instanceof Error ? error.message : "Initialization request failed").slice(0, 200);
    const { error: attemptError } = await admin.from("service_quote_payment_attempts")
      .update({ status: "failed", gateway_response: message }).eq("reference", reference);
    const { error: installmentError } = await admin.from("service_quote_installments")
      .update({ status: "failed" }).eq("id", claimed.id).eq("paystack_reference", reference);
    if (attemptError || installmentError) return json(req, { error: "could_not_record_initialization_failure" }, 500);
    return json(req, { error: "paystack_initialization_failed" }, 502);
  }

  const authorizationUrl = String(payload.data.authorization_url);
  const { error: attemptUpdateError } = await admin.from("service_quote_payment_attempts")
    .update({ authorization_url: authorizationUrl }).eq("reference", reference);
  if (attemptUpdateError) {
    console.error("Could not persist Paystack authorization URL", attemptUpdateError);
    return json(req, { error: "could_not_save_payment_reference" }, 500);
  }
  const { error: installmentUpdateError } = await admin.from("service_quote_installments")
    .update({ authorization_url: authorizationUrl })
    .eq("id", claimed.id).eq("status", "pending").eq("paystack_reference", reference);
  if (installmentUpdateError) {
    console.error("Could not attach Paystack authorization URL to installment", installmentUpdateError);
    return json(req, { error: "could_not_save_payment_reference" }, 500);
  }

  return json(req, pendingResponse({
    stage: claimed.stage,
    percentage: claimed.percentage,
    amount_kes: claimed.amount_kes,
    authorization_url: authorizationUrl,
  }));
});

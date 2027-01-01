import { corsHeaders, json, serviceClient, sha256 } from "../_shared/quote-payments.ts";
import { MpesaError, startBuyGoodsStkPush } from "../_shared/mpesa.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  let body: { token?: string; phone?: string; inspect?: boolean };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const token = String(body.token ?? "");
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
  if (body.inspect === true) {
    const summary = {
      status: installment.status,
      stage: installment.stage,
      percentage: installment.percentage,
      amount_kes: installment.amount_kes,
      expires_at: installment.token_expires_at,
      reference: installment.paystack_reference,
    };
    if (installment.status === "paid") return json(req, { ...summary, message: "This installment has already been paid." });
    if (installment.status === "review_required") {
      return json(req, { ...summary, error: "payment_review_required", message: "This transaction needs a manual check. Please contact Venus before retrying or making another payment." }, 409);
    }
    if (installment.amount_kes > 250000) {
      return json(req, {
        ...summary,
        error: "mpesa_transaction_limit_exceeded",
        message: "This amount is over the KSh 250,000 M-Pesa limit and cannot be paid by STK in one go. Venus will contact you to arrange payment.",
      }, 400);
    }
    if (installment.status === "pending") {
      return json(req, {
        ...summary,
        provider: "mpesa",
        message: "An M-Pesa prompt is already active. Check payment status before starting another.",
      }, 202);
    }
    if (installment.status === "failed") {
      return json(req, { ...summary, message: "The previous M-Pesa prompt was cancelled or not completed. You can try again using this secure link." });
    }
    return json(req, { ...summary, message: "This payment link is ready." });
  }
  if (installment.status === "paid") return json(req, { status: "paid", message: "This installment has already been paid." });
  if (installment.status === "review_required") return json(req, { error: "payment_review_required" }, 409);

  if (installment.status === "pending") {
    const reference = String(installment.paystack_reference ?? "");
    if (!reference) return json(req, { error: "checkout_initializing", message: "A payment request is already being prepared. Retry shortly." }, 409);
    const { data: activeAttempt, error: attemptError } = await admin.from("service_quote_payment_attempts")
      .select("id,reference,provider,status,checkout_request_id,phone_last4,paid_at").eq("installment_id", installment.id)
      .eq("reference", reference).maybeSingle();
    if (attemptError) return json(req, { error: "could_not_check_payment_attempt" }, 500);
    if (!activeAttempt) {
      if (installment.authorization_url) {
        return json(req, { error: "legacy_payment_requires_review", message: "An older payment link needs manual reconciliation before a new M-Pesa payment can start." }, 409);
      }
      return json(req, { error: "checkout_initializing", message: "A payment request is already being prepared. Retry shortly." }, 409);
    }
    if (activeAttempt.status === "paid") {
      const paidAt = activeAttempt.paid_at ?? new Date().toISOString();
      const { error: paidError } = await admin.from("service_quote_installments")
        .update({ status: "paid", paid_at: paidAt }).eq("id", installment.id).neq("status", "paid");
      if (paidError) return json(req, { error: "could_not_record_payment" }, 500);
      return json(req, { status: "paid", message: "This installment has already been paid." });
    }
    if (activeAttempt.provider === "mpesa" && activeAttempt.status === "pending") {
      return json(req, { status: "pending", provider: "mpesa", reference: activeAttempt.reference,
        amount_kes: installment.amount_kes, percentage: installment.percentage, stage: installment.stage,
        phone_last4: activeAttempt.phone_last4,
        message: activeAttempt.checkout_request_id
          ? "An M-Pesa prompt is already active. Check payment status before starting another."
          : "The M-Pesa request is being prepared. Refresh shortly before trying again." }, 202);
    }
    if (activeAttempt.status === "failed" || activeAttempt.status === "abandoned") {
      const { error: releaseError } = await admin.from("service_quote_installments").update({ status: "failed", authorization_url: null })
        .eq("id", installment.id).eq("status", "pending").eq("paystack_reference", reference);
      if (releaseError) return json(req, { error: "could_not_record_payment_status" }, 500);
      installment.status = "failed";
    } else {
      const message = "An older payment attempt cannot be resumed. Venus must reconcile it manually before another M-Pesa payment can start.";
      const { error: attemptReviewError } = await admin.from("service_quote_payment_attempts")
        .update({ status: "review_required", gateway_response: message }).eq("id", activeAttempt.id).eq("status", "pending");
      const { error: installmentReviewError } = await admin.from("service_quote_installments")
        .update({ status: "review_required" }).eq("id", installment.id).eq("status", "pending");
      if (attemptReviewError || installmentReviewError) return json(req, { error: "could_not_flag_payment_for_review" }, 500);
      return json(req, { error: "legacy_payment_requires_review", message }, 409);
    }
  }

  if (!["link_issued", "failed", "pending"].includes(installment.status)) {
    return json(req, { error: "milestone_not_payable" }, 409);
  }
  const { data: quote } = await admin.from("service_quotes")
    .select("id,quote_request_id,status").eq("id", installment.service_quote_id).maybeSingle();
  if (!quote || quote.status === "cancelled") return json(req, { error: "quote_not_payable" }, 409);
  const { data: request } = await admin.from("quote_requests")
    .select("id,status").eq("id", quote.quote_request_id).maybeSingle();
  if (!request || request.status !== "won") return json(req, { error: "quote_not_accepted" }, 409);

  const { data: providerSetting, error: providerError } = await admin.from("payment_provider_settings")
    .select("enabled").eq("provider", "mpesa").maybeSingle();
  if (providerError) return json(req, { error: "could_not_check_payment_provider" }, 500);
  if (providerSetting?.enabled !== true) return json(req, { error: "mpesa_provider_disabled" }, 503);
  if (installment.amount_kes > 250000) return json(req, {
    error: "mpesa_transaction_limit_exceeded",
    message: "This amount is over the KSh 250,000 M-Pesa limit and cannot be paid by STK in one go. Venus will contact you to arrange payment.",
  }, 400);
  const phone = String(body.phone ?? "");
  if (!phone.trim()) return json(req, { error: "invalid_mpesa_phone", message: "Enter the Kenyan M-Pesa number that should receive the STK prompt." }, 400);

  const reference = "VENUSQ-" + crypto.randomUUID().replace(/-/g, "");
  const { data: claimed, error: claimError } = await admin.from("service_quote_installments")
    .update({ status: "pending", paystack_reference: reference, authorization_url: null })
    .eq("id", installment.id).eq("token_hash", tokenHash)
    .in("status", ["link_issued", "failed"])
    .select("id,stage,percentage,amount_kes").maybeSingle();
  if (claimError) return json(req, { error: "could_not_reserve_checkout" }, 500);
  if (!claimed) {
    const { data: latest, error: latestError } = await admin.from("service_quote_installments")
      .select("status,stage,percentage,amount_kes").eq("id", installment.id).maybeSingle();
    if (latestError) return json(req, { error: "could_not_check_checkout_state" }, 500);
    if (latest?.status === "paid") return json(req, { status: "paid", message: "This installment has already been paid." });
    return json(req, { error: "checkout_initializing", message: "A payment request is already being prepared. Retry shortly." }, 409);
  }

  const { error: attemptInsertError } = await admin.from("service_quote_payment_attempts").insert({
    installment_id: claimed.id, provider: "mpesa", reference, amount_kes: claimed.amount_kes, currency: "KES", status: "pending",
  });
  if (attemptInsertError) {
    await admin.from("service_quote_installments").update({ status: "failed", paystack_reference: null, authorization_url: null })
      .eq("id", claimed.id).eq("paystack_reference", reference);
    return json(req, { error: "could_not_create_payment_attempt" }, 500);
  }

  try {
    const stk = await startBuyGoodsStkPush({
      amountKes: claimed.amount_kes, phone, accountReference: reference.slice(0, 12), transactionDesc: "VENUS SERVICE",
    });
    const { error: attemptUpdateError } = await admin.from("service_quote_payment_attempts").update({
      checkout_request_id: stk.checkoutRequestId, merchant_request_id: stk.merchantRequestId,
      phone_last4: stk.phoneLast4, gateway_response: "M-Pesa STK prompt sent",
    }).eq("reference", reference).eq("status", "pending");
    if (attemptUpdateError) throw new Error("Could not save the M-Pesa payment request.");
    return json(req, { status: "pending", provider: "mpesa", reference, amount_kes: claimed.amount_kes,
      percentage: claimed.percentage, stage: claimed.stage,
      message: "M-Pesa prompt sent. Enter your PIN on your phone; Venus will confirm the payment automatically." }, 202);
  } catch (error) {
    const message = String(error instanceof Error ? error.message : "M-Pesa initialization failed").slice(0, 220);
    await admin.from("service_quote_payment_attempts").update({ status: "failed", gateway_response: message }).eq("reference", reference);
    await admin.from("service_quote_installments").update({ status: "failed" }).eq("id", claimed.id).eq("paystack_reference", reference);
    const status = error instanceof MpesaError ? error.status : 502;
    return json(req, { error: "mpesa_initialization_failed", message,
      ...(error instanceof MpesaError && error.issues.length ? { providerIssues: error.issues } : {}) }, status);
  }
});

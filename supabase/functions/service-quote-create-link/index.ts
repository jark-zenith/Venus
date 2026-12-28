import { corsHeaders, createToken, json, paystackTestSecret, serviceClient, sha256, siteOrigin, userClient, verifyPaystack } from "../_shared/quote-payments.ts";
import { hasAal2 } from "../_shared/jwt-aal.js";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  const user = userClient(req);
  const { data: { user: actor }, error: authError } = await user.auth.getUser();
  if (authError || !actor) return json(req, { error: "unauthorized" }, 401);
  if (!hasAal2(req)) {
    return json(req, { error: "mfa_required", message: "Complete multi-factor authentication before creating an administrative payment link." }, 403);
  }
  const { data: adminRow, error: adminError } = await user.from("admin_users")
    .select("user_id").eq("user_id", actor.id).maybeSingle();
  if (adminError || !adminRow) return json(req, { error: "forbidden" }, 403);

  let body: { installment_id?: string };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const installmentId = String(body.installment_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(installmentId)) return json(req, { error: "invalid_installment" }, 400);

  const admin = serviceClient();
  const { data: installment, error } = await admin.from("service_quote_installments")
    .select("id,service_quote_id,stage,status,amount_kes,paystack_reference").eq("id", installmentId).maybeSingle();
  if (error || !installment) return json(req, { error: "installment_not_found" }, 404);
  const { data: quote } = await admin.from("service_quotes")
    .select("id,quote_request_id,status").eq("id", installment.service_quote_id).maybeSingle();
  if (!quote || quote.status === "cancelled") return json(req, { error: "quote_not_payable" }, 409);
  const { data: request } = await admin.from("quote_requests")
    .select("status").eq("id", quote.quote_request_id).maybeSingle();
  if (request?.status !== "won") return json(req, { error: "quote_not_accepted" }, 409);

  if (installment.status === "pending") {
    if (!installment.paystack_reference) return json(req, { error: "payment_reference_missing" }, 409);
    const { data: attempt } = await admin.from("service_quote_payment_attempts")
      .select("id,provider,status,checkout_request_id").eq("installment_id", installment.id).eq("reference", installment.paystack_reference).maybeSingle();
    if (!attempt) {
      await admin.from("service_quote_installments").update({ status: "review_required" }).eq("id", installment.id);
      return json(req, { status: "review_required", message: "The current payment attempt needs manual review." });
    }
    if (attempt.provider === "mpesa") {
      return json(req, {
        status: "pending",
        provider: "mpesa",
        message: attempt.checkout_request_id
          ? "The M-Pesa STK request is still awaiting Safaricom callback confirmation. Do not issue another payment request yet."
          : "The M-Pesa request is being prepared. Refresh shortly before issuing another payment request.",
      });
    }
    try {
      const testSecret = paystackTestSecret();
      if (!testSecret) return json(req, { error: "paystack_test_mode_not_configured" }, 503);
      const verified = await verifyPaystack(installment.paystack_reference, installment.amount_kes, testSecret);
      if (verified.success) {
        const paidAt = verified.paidAt ?? new Date().toISOString();
        const { error: attemptUpdateError } = await admin.from("service_quote_payment_attempts").update({
          status: "paid", paid_at: paidAt, transaction_id: verified.transactionId,
          channel: verified.channel, receipt_number: verified.receiptNumber,
          gateway_response: verified.gatewayResponse,
        }).eq("id", attempt.id);
        const { error: installmentUpdateError } = await admin.from("service_quote_installments").update({ status: "paid", paid_at: paidAt }).eq("id", installment.id);
        if (attemptUpdateError || installmentUpdateError) return json(req, { error: "could_not_record_verified_payment" }, 500);
        return json(req, { status: "paid", message: "The current payment has already been verified." });
      }
      if (["failed", "abandoned"].includes(verified.status)) {
        await admin.from("service_quote_payment_attempts").update({
          status: verified.status === "abandoned" ? "abandoned" : "failed",
          gateway_response: verified.gatewayResponse ?? verified.status,
        }).eq("id", attempt.id);
        await admin.from("service_quote_installments").update({ status: "failed" }).eq("id", installment.id);
        installment.status = "failed";
      } else if (verified.status === "success") {
        const { error: attemptUpdateError } = await admin.from("service_quote_payment_attempts").update({
          status: "review_required",
          gateway_response: "Payment verification mismatch: expected KES " + installment.amount_kes + " but Paystack returned " + verified.currency + " " + verified.amount,
        }).eq("id", attempt.id);
        const { error: installmentUpdateError } = await admin.from("service_quote_installments").update({ status: "review_required" }).eq("id", installment.id);
        if (attemptUpdateError || installmentUpdateError) return json(req, { error: "could_not_flag_payment_for_review" }, 500);
        return json(req, { status: "review_required", message: "Paystack returned a successful transaction with mismatched details. Review it before issuing another link." });
      } else {
        return json(req, { status: "pending", message: "The existing Paystack transaction is still pending. Use its current checkout link." });
      }
    } catch (error) {
      console.error("Could not verify the existing Paystack attempt before link renewal", error);
      return json(req, { error: "payment_verification_unavailable" }, 503);
    }
  }

  if (!["due", "failed", "link_issued"].includes(installment.status)) {
    return json(req, { error: "milestone_not_due" }, 409);
  }

  const token = createToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  // Compare-and-set the status so a concurrent checkout claim (pending) cannot
  // be overwritten by an administrator renewing this link.
  const { data: renewed, error: updateError } = await admin.from("service_quote_installments").update({
    status: "link_issued",
    token_hash: await sha256(token),
    token_expires_at: expiresAt,
    paystack_reference: null,
    authorization_url: null,
  }).eq("id", installmentId).in("status", ["due", "failed", "link_issued"]).select("id").maybeSingle();
  if (updateError) return json(req, { error: "could_not_create_payment_link" }, 500);
  if (!renewed) return json(req, { error: "checkout_already_started", message: "Checkout has already started for this installment. Verify its current payment before renewing the link." }, 409);

  return json(req, {
    checkout_url: siteOrigin() + "/pages/quote-payment?token=" + encodeURIComponent(token),
    expires_at: expiresAt,
    stage: installment.stage,
  });
});

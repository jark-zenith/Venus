// Customer-initiated payment for an approved service quotation milestone.
//
// Customer-initiated payment link for an approved service quotation milestone.
// The caller must own the quote. New payment attempts use M-Pesa only; older
// Paystack attempts are verified solely for reconciliation and are never resumed.
// A short re-issue cooldown and hourly per-customer cap limit abuse.

import { corsHeaders, createToken, json, paystackTestSecret, serviceClient, sha256, siteOrigin, userClient, verifyPaystack } from "../_shared/quote-payments.ts";

const PAYABLE_STATUSES = ["due", "failed", "link_issued"];
const LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000; // same lifetime as service-quote-create-link
const REISSUE_COOLDOWN_MS = 20 * 1000;
const INITIALIZING_GRACE_MS = 2 * 60 * 1000;
const HOURLY_LINK_LIMIT = 12;
const AUDIT_ACTION = "CUSTOMER_PAYMENT_LINK";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  const user = userClient(req);
  const { data: authData, error: authError } = await user.auth.getUser();
  const actor = authData?.user;
  if (authError || !actor) return json(req, { error: "unauthorized" }, 401);

  let body: { installment_id?: unknown };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const installmentId = String(body?.installment_id ?? "");
  if (!UUID_PATTERN.test(installmentId)) return json(req, { error: "invalid_installment" }, 400);

  const admin = serviceClient();

  const { data: account, error: accountError } = await admin.from("account_status")
    .select("is_suspended").eq("user_id", actor.id).maybeSingle();
  if (accountError) return json(req, { error: "could_not_check_account" }, 500);
  if (account?.is_suspended) return json(req, { error: "account_suspended" }, 403);

  const { data: installment, error: installmentError } = await admin.from("service_quote_installments")
    .select("id,service_quote_id,stage,percentage,amount_kes,status,paystack_reference,authorization_url,token_expires_at,updated_at")
    .eq("id", installmentId).maybeSingle();
  if (installmentError) return json(req, { error: "could_not_load_installment" }, 500);
  if (!installment) return json(req, { error: "installment_not_found" }, 404);

  const { data: quote, error: quoteError } = await admin.from("service_quotes")
    .select("id,quote_request_id,status").eq("id", installment.service_quote_id).maybeSingle();
  if (quoteError) return json(req, { error: "could_not_load_installment" }, 500);
  const { data: request, error: requestError } = quote
    ? await admin.from("quote_requests").select("id,user_id,status").eq("id", quote.quote_request_id).maybeSingle()
    : { data: null, error: null };
  if (requestError) return json(req, { error: "could_not_load_installment" }, 500);

  // Ownership: the same response as a missing installment, so ids cannot be probed.
  if (!quote || !request || request.user_id !== actor.id) return json(req, { error: "installment_not_found" }, 404);
  if (quote.status === "cancelled") return json(req, { error: "quote_not_payable" }, 409);
  if (request.status !== "won") return json(req, { error: "quote_not_accepted" }, 409);

  const summary = { stage: installment.stage, amount_kes: installment.amount_kes, percentage: installment.percentage };

  if (installment.status === "paid") {
    return json(req, { status: "paid", message: "This milestone has already been paid.", ...summary });
  }
  if (installment.status === "review_required") return json(req, { error: "payment_review_required" }, 409);
  if (installment.status === "cancelled") return json(req, { error: "milestone_cancelled" }, 409);

  if (installment.status === "pending") {
    const reference = installment.paystack_reference as string | null;
    if (!reference) return json(req, { error: "payment_reference_missing" }, 409);
    const { data: attempt, error: attemptError } = await admin.from("service_quote_payment_attempts")
      .select("id,provider,status,checkout_request_id,phone_last4,authorization_url").eq("installment_id", installment.id).eq("reference", reference).maybeSingle();
    if (attemptError) return json(req, { error: "could_not_check_payment_attempt" }, 500);
    if (!attempt) {
      // service-quote-checkout claims the installment a moment before it records
      // the attempt; only flag a manual review once that window has passed.
      const updatedAt = new Date(String(installment.updated_at)).getTime();
      if (Number.isFinite(updatedAt) && Date.now() - updatedAt < INITIALIZING_GRACE_MS) {
        return json(req, { error: "checkout_initializing" }, 409);
      }
      const { error: flagError } = await admin.from("service_quote_installments")
        .update({ status: "review_required" })
        .eq("id", installment.id).eq("status", "pending").eq("paystack_reference", reference);
      if (flagError) return json(req, { error: "could_not_flag_payment_for_review" }, 500);
      return json(req, { status: "review_required", message: "The current payment attempt needs a manual check by Venus. Contact support before paying again." });
    }

    if (attempt.provider === "mpesa") {
      if (attempt.status === "pending" && attempt.checkout_request_id) {
        return json(req, { status: "pending", provider: "mpesa", reference,
          phone_last4: attempt.phone_last4, ...summary,
          message: "An M-Pesa prompt is already active. Check its status before starting another payment." }, 202);
      }
      if (attempt.status === "failed" || attempt.status === "abandoned") {
        const { error: releaseError } = await admin.from("service_quote_installments")
          .update({ status: "failed", authorization_url: null })
          .eq("id", installment.id).eq("status", "pending").eq("paystack_reference", reference);
        if (releaseError) return json(req, { error: "could_not_record_payment_status" }, 500);
        installment.status = "failed";
      } else {
        return json(req, { status: "review_required", message: "The M-Pesa attempt needs manual reconciliation. Contact Venus before paying again." }, 409);
      }
    } else try {
      const testSecret = paystackTestSecret();
      if (!testSecret) return json(req, { error: "paystack_test_mode_not_configured" }, 503);
      const verified = await verifyPaystack(reference, installment.amount_kes, testSecret);
      if (verified.success) {
        const paidAt = verified.paidAt ?? new Date().toISOString();
        const { error: attemptUpdateError } = await admin.from("service_quote_payment_attempts").update({
          status: "paid", paid_at: paidAt, transaction_id: verified.transactionId,
          channel: verified.channel, receipt_number: verified.receiptNumber,
          gateway_response: verified.gatewayResponse,
        }).eq("id", attempt.id).in("status", ["pending", "failed", "abandoned"]);
        const { error: installmentUpdateError } = await admin.from("service_quote_installments")
          .update({ status: "paid", paid_at: paidAt }).eq("id", installment.id).neq("status", "paid");
        if (attemptUpdateError || installmentUpdateError) return json(req, { error: "could_not_record_verified_payment" }, 500);
        return json(req, { status: "paid", message: "Your payment for this milestone has been verified.", ...summary });
      }
      if (["failed", "abandoned"].includes(verified.status)) {
        const { error: attemptUpdateError } = await admin.from("service_quote_payment_attempts").update({
          status: verified.status === "abandoned" ? "abandoned" : "failed",
          gateway_response: verified.gatewayResponse ?? verified.status,
        }).eq("id", attempt.id).eq("status", "pending");
        if (attemptUpdateError) return json(req, { error: "could_not_record_payment_status" }, 500);
        const { data: released, error: releaseError } = await admin.from("service_quote_installments")
          .update({ status: "failed" })
          .eq("id", installment.id).eq("status", "pending").eq("paystack_reference", reference)
          .select("id").maybeSingle();
        if (releaseError) return json(req, { error: "could_not_record_payment_status" }, 500);
        if (!released) return json(req, { error: "checkout_already_started" }, 409);
        installment.status = "failed";
      } else if (verified.status === "success") {
        const { error: attemptUpdateError } = await admin.from("service_quote_payment_attempts").update({
          status: "review_required",
          gateway_response: "Legacy payment verification mismatch: expected KES " + installment.amount_kes + " but the provider returned " + verified.currency + " " + verified.amount,
        }).eq("id", attempt.id);
        const { error: installmentUpdateError } = await admin.from("service_quote_installments")
          .update({ status: "review_required" }).eq("id", installment.id).neq("status", "paid");
        if (attemptUpdateError || installmentUpdateError) return json(req, { error: "could_not_flag_payment_for_review" }, 500);
        return json(req, { status: "review_required", message: "An older payment returned details that need a manual check. Contact Venus support before paying again." });
      } else {
        return json(req, { status: "review_required", message: "An older payment request is still pending. Contact Venus to reconcile it before starting a new M-Pesa payment." }, 409);
      }
    } catch (error) {
      console.error("Could not verify the existing Paystack attempt before issuing a customer payment link", error);
      return json(req, { error: "payment_verification_unavailable" }, 503);
    }
  }

  if (!PAYABLE_STATUSES.includes(installment.status)) return json(req, { error: "milestone_not_due" }, 409);

  // A link issued moments ago is probably open in another tab: do not invalidate it.
  if (installment.status === "link_issued" && installment.token_expires_at) {
    const issuedAt = new Date(String(installment.token_expires_at)).getTime() - LINK_TTL_MS;
    if (Number.isFinite(issuedAt) && Date.now() - issuedAt < REISSUE_COOLDOWN_MS) {
      return json(req, { error: "checkout_recently_started" }, 429);
    }
  }

  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count: recentLinks, error: countError } = await admin.from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("actor_id", actor.id).eq("action", AUDIT_ACTION).gte("created_at", since);
  if (countError) return json(req, { error: "could_not_create_payment_link" }, 500);
  if ((recentLinks ?? 0) >= HOURLY_LINK_LIMIT) return json(req, { error: "rate_limited" }, 429);

  const token = createToken();
  const expiresAt = new Date(Date.now() + LINK_TTL_MS).toISOString();
  // Compare-and-set, exactly like the administrator flow, so a concurrent
  // checkout claim (pending) is never overwritten.
  const { data: renewed, error: updateError } = await admin.from("service_quote_installments").update({
    status: "link_issued",
    token_hash: await sha256(token),
    token_expires_at: expiresAt,
    paystack_reference: null,
    authorization_url: null,
  }).eq("id", installment.id).in("status", PAYABLE_STATUSES).select("id").maybeSingle();
  if (updateError) return json(req, { error: "could_not_create_payment_link" }, 500);
  if (!renewed) return json(req, { error: "checkout_already_started" }, 409);

  const { error: auditError } = await admin.from("audit_log").insert({
    actor_id: actor.id,
    action: AUDIT_ACTION,
    entity: "service_quote_installments",
    entity_id: installment.id,
    meta: { stage: installment.stage, amount_kes: installment.amount_kes, previous_status: installment.status },
  });
  if (auditError) console.error("Could not audit a customer payment link", auditError.message);

  return json(req, {
    checkout_url: siteOrigin() + "/pages/quote-payment?token=" + encodeURIComponent(token),
    expires_at: expiresAt,
    ...summary,
  });
});

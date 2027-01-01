import { corsHeaders, createToken, json, serviceClient, sha256, siteOrigin, userClient } from "../_shared/quote-payments.ts";
import { hasAal2 } from "../_shared/jwt-aal.js";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  const user = userClient(req);
  const { data: { user: actor }, error: authError } = await user.auth.getUser();
  if (authError || !actor) return json(req, { error: "unauthorized" }, 401);
  const { data: adminRow, error: adminError } = await user.from("admin_users")
    .select("user_id").eq("user_id", actor.id).maybeSingle();
  if (adminError || !adminRow) return json(req, { error: "forbidden" }, 403);
  // admin_users is the owner registry. Owners are explicitly exempt from the
  // staff AAL2 requirement in public.my_staff_access(); keep this guard aligned
  // so an owner password session is not rejected before the admin check.
  if (!hasAal2(req)) return json(req, { error: "mfa_required" }, 403);

  let body: { installment_id?: string };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const installmentId = String(body.installment_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(installmentId)) return json(req, { error: "invalid_installment" }, 400);

  const admin = serviceClient();
  const { data: installment, error } = await admin.from("service_quote_installments")
    .select("id,service_quote_id,stage,status,amount_kes,paystack_reference,token_hash,token_expires_at").eq("id", installmentId).maybeSingle();
  if (error || !installment) return json(req, { error: "installment_not_found" }, 404);
  const { data: quote } = await admin.from("service_quotes")
    .select("id,quote_request_id,status").eq("id", installment.service_quote_id).maybeSingle();
  if (!quote || quote.status === "cancelled") return json(req, { error: "quote_not_payable" }, 409);
  const { data: request } = await admin.from("quote_requests")
    .select("status,user_id,name,service").eq("id", quote.quote_request_id).maybeSingle();
  if (request?.status !== "won") return json(req, { error: "quote_not_accepted" }, 409);

  if (installment.status === "pending") {
    if (!installment.paystack_reference) return json(req, { error: "payment_reference_missing" }, 409);
    const { data: attempt } = await admin.from("service_quote_payment_attempts")
      .select("id,provider,status,checkout_request_id,paid_at").eq("installment_id", installment.id).eq("reference", installment.paystack_reference).maybeSingle();
    if (!attempt) {
      await admin.from("service_quote_installments").update({ status: "review_required" }).eq("id", installment.id);
      return json(req, { status: "review_required", message: "The current payment attempt needs manual review." });
    }
    if (attempt.provider === "mpesa" && attempt.status === "awaiting_confirmation") {
      return json(req, {
        status: "awaiting_confirmation",
        provider: "mpesa",
        message: "We've received your M-Pesa payment and are confirming it. No need to pay again.",
      }, 202);
    }
    if (attempt.provider === "mpesa" && attempt.status === "pending") {
      return json(req, {
        status: "pending",
        provider: "mpesa",
        message: attempt.checkout_request_id
          ? "The M-Pesa STK request is still awaiting Safaricom callback confirmation. Do not issue another payment request yet."
          : "The M-Pesa request is being prepared. Refresh shortly before issuing another payment request.",
      });
    }
    if (attempt.status === "paid") {
      const paidAt = attempt.paid_at ?? new Date().toISOString();
      const { error: paidError } = await admin.from("service_quote_installments")
        .update({ status: "paid", paid_at: paidAt }).eq("id", installment.id).neq("status", "paid");
      if (paidError) return json(req, { error: "could_not_record_verified_payment" }, 500);
      return json(req, { status: "paid", message: "The current payment has already been verified." });
    }
    if (attempt.status === "failed" || attempt.status === "abandoned") {
      const { error: releaseError } = await admin.from("service_quote_installments")
        .update({ status: "failed", authorization_url: null }).eq("id", installment.id).eq("status", "pending");
      if (releaseError) return json(req, { error: "could_not_record_payment_status" }, 500);
      installment.status = "failed";
    } else {
      const message = "This payment attempt needs manual reconciliation. Contact Venus before issuing a new M-Pesa payment link.";
      const { error: attemptReviewError } = await admin.from("service_quote_payment_attempts")
        .update({ status: "review_required", gateway_response: message }).eq("id", attempt.id).eq("status", "pending");
      const { error: installmentReviewError } = await admin.from("service_quote_installments")
        .update({ status: "review_required" }).eq("id", installment.id).eq("status", "pending");
      if (attemptReviewError || installmentReviewError) return json(req, { error: "could_not_flag_payment_for_review" }, 500);
      return json(req, { status: "review_required", message }, 409);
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

  const checkoutUrl = siteOrigin() + "/pages/quote-payment?token=" + encodeURIComponent(token);
  let notificationSent = false;
  if (request.user_id) {
    const stageLabel = installment.stage === "deposit" ? "deposit" : installment.stage === "completion" ? "completion" : "handover";
    const notification = {
      user_id: request.user_id,
      category: "payment",
      title: `Your ${stageLabel} payment link is ready`,
      body: `Your ${stageLabel} payment of KES ${Number(installment.amount_kes).toLocaleString("en-KE")} is ready. Open the secure link, enter your M-Pesa phone number and wait for the STK prompt. This link expires in 7 days.`,
      link_path: "/pages/quote-payment?token=" + encodeURIComponent(token),
      entity_id: installmentId,
      read_at: null,
      created_at: new Date().toISOString(),
    };
    const { data: existingNotification, error: notificationLookupError } = await admin.from("user_notifications")
      .select("id").eq("user_id", request.user_id).eq("category", "payment").eq("entity_id", installmentId)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (notificationLookupError) {
      await admin.from("service_quote_installments").update({ status: installment.status, token_hash: installment.token_hash, token_expires_at: installment.token_expires_at })
        .eq("id", installmentId).eq("token_hash", await sha256(token));
      return json(req, { error: "could_not_notify_customer", message: "The payment link was prepared but the customer notification could not be checked. Please retry." }, 500);
    }
    const notificationResult = existingNotification
      ? await admin.from("user_notifications").update(notification).eq("id", existingNotification.id).select("id").maybeSingle()
      : await admin.from("user_notifications").insert(notification).select("id").maybeSingle();
    if (notificationResult.error || !notificationResult.data) {
      await admin.from("service_quote_installments").update({ status: installment.status, token_hash: installment.token_hash, token_expires_at: installment.token_expires_at })
        .eq("id", installmentId).eq("token_hash", await sha256(token));
      return json(req, { error: "could_not_notify_customer", message: "The payment link could not be delivered to the customer's Venus notifications. Please retry." }, 500);
    }
    notificationSent = true;
  }

  return json(req, {
    checkout_url: checkoutUrl,
    expires_at: expiresAt,
    stage: installment.stage,
    notification_sent: notificationSent,
  });
});

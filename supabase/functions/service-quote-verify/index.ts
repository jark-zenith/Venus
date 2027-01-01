import { corsHeaders, json, serviceClient, sha256 } from "../_shared/quote-payments.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  let body: { token?: string; reference?: string };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const token = String(body.token ?? "");
  const reference = String(body.reference ?? "");
  if (token.length < 32 || token.length > 128 || !/^VENUSQ-[A-Za-z0-9-]{20,80}$/.test(reference)) {
    return json(req, { error: "invalid_payment_reference" }, 400);
  }

  const admin = serviceClient();
  const { data: installment, error } = await admin.from("service_quote_installments")
    .select("id,service_quote_id,stage,percentage,amount_kes,status,paystack_reference")
    .eq("token_hash", await sha256(token)).maybeSingle();
  if (error || !installment) return json(req, { error: "invalid_payment_link" }, 404);
  if (installment.status === "paid") {
    return json(req, { status: "paid", stage: installment.stage, amount_kes: installment.amount_kes, percentage: installment.percentage, message: "Payment confirmed." });
  }
  if (installment.status === "review_required" && installment.paystack_reference === reference) {
    return json(req, { status: "review_required", stage: installment.stage, amount_kes: installment.amount_kes, percentage: installment.percentage, message: "Payment details require manual review. Contact Venus before retrying." });
  }
  if (!["pending", "failed"].includes(installment.status) || installment.paystack_reference !== reference) {
    return json(req, { error: "payment_reference_mismatch" }, 409);
  }

  const { data: attempt, error: attemptError } = await admin.from("service_quote_payment_attempts")
    .select("id,amount_kes,status,provider,checkout_request_id,receipt_number,gateway_response,paid_at").eq("installment_id", installment.id).eq("reference", reference).maybeSingle();
  if (attemptError) return json(req, { error: "could_not_load_payment_attempt" }, 500);
  if (!attempt) return json(req, { error: "payment_attempt_not_found" }, 404);
  if (attempt.provider === "mpesa") {
    if (attempt.status === "paid" || installment.status === "paid") {
      const paidAt = attempt.paid_at ?? new Date().toISOString();
      const { error: installmentUpdateError } = await admin.from("service_quote_installments")
        .update({ status: "paid", paid_at: paidAt }).eq("id", installment.id).neq("status", "paid");
      if (installmentUpdateError) return json(req, { error: "could_not_record_payment" }, 500);
      return json(req, { status: "paid", stage: installment.stage, amount_kes: attempt.amount_kes, percentage: installment.percentage, receipt_number: attempt.receipt_number, message: "M-Pesa payment confirmed." });
    }
    if (attempt.status === "review_required" || installment.status === "review_required") {
      return json(req, { status: "review_required", stage: installment.stage, amount_kes: attempt.amount_kes, percentage: installment.percentage, message: "M-Pesa payment details require manual review." }, 409);
    }
    if (attempt.status === "awaiting_confirmation") {
      return json(req, { status: "awaiting_confirmation", stage: installment.stage, amount_kes: attempt.amount_kes, percentage: installment.percentage, message: "We've received your M-Pesa payment and are confirming it. No need to pay again." }, 202);
    }
    if (attempt.status === "pending") {
      return json(req, { status: "pending", stage: installment.stage, amount_kes: attempt.amount_kes, percentage: installment.percentage, message: "Waiting for M-Pesa callback confirmation." }, 202);
    }
    return json(req, { status: "failed", stage: installment.stage, amount_kes: attempt.amount_kes, percentage: installment.percentage, message: "M-Pesa did not confirm this payment. You can start a new attempt." }, 402);
  }
  if (attempt.status === "paid") {
    const paidAt = attempt.paid_at ?? new Date().toISOString();
    const { error: installmentUpdateError } = await admin.from("service_quote_installments")
      .update({ status: "paid", paid_at: paidAt }).eq("id", installment.id).neq("status", "paid");
    if (installmentUpdateError) return json(req, { error: "could_not_record_payment" }, 500);
    return json(req, { status: "paid", stage: installment.stage, amount_kes: attempt.amount_kes, percentage: installment.percentage, message: "Payment confirmed." });
  }
  if (attempt.status === "failed" || attempt.status === "abandoned") {
    const { error: installmentUpdateError } = await admin.from("service_quote_installments")
      .update({ status: "failed" }).eq("id", installment.id).neq("status", "paid");
    if (installmentUpdateError) return json(req, { error: "could_not_record_payment_status" }, 500);
    return json(req, { status: "failed", stage: installment.stage, amount_kes: attempt.amount_kes, percentage: installment.percentage, message: "The previous payment attempt did not complete. You can start a new M-Pesa payment." }, 402);
  }
  const message = "This is a legacy payment attempt from a disabled provider. Venus must reconcile it manually before another M-Pesa payment can be started.";
  const { error: attemptReviewError } = await admin.from("service_quote_payment_attempts")
    .update({ status: "review_required", gateway_response: message }).eq("id", attempt.id).eq("status", "pending");
  const { error: installmentReviewError } = await admin.from("service_quote_installments")
    .update({ status: "review_required" }).eq("id", installment.id).neq("status", "paid");
  if (attemptReviewError || installmentReviewError) return json(req, { error: "could_not_flag_payment_for_review" }, 500);
  return json(req, { status: "review_required", stage: installment.stage, amount_kes: attempt.amount_kes, percentage: installment.percentage, message }, 409);
});

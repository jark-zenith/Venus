import { json, serviceClient, validPaystackWebhook, verifyPaystack } from "../_shared/quote-payments.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const rawBody = new Uint8Array(await req.arrayBuffer());
  if (!await validPaystackWebhook(req, rawBody)) {
    return new Response("Invalid webhook signature", { status: 401 });
  }

  let event: { event?: string; data?: { reference?: string; gateway_response?: string } };
  try { event = JSON.parse(new TextDecoder().decode(rawBody)); } catch { return new Response("Invalid JSON", { status: 400 }); }
  const eventName = String(event.event ?? "");
  if (!["charge.success", "transaction.success", "charge.failed", "transaction.failed"].includes(eventName)) {
    return new Response("Event received", { status: 200 });
  }

  const reference = String(event.data?.reference ?? "");
  if (!/^VENUSQ-[A-Za-z0-9-]{20,80}$/.test(reference)) return new Response("Event received", { status: 200 });

  const admin = serviceClient();
  const { data: attempt } = await admin.from("service_quote_payment_attempts")
    .select("id,installment_id,amount_kes,status").eq("reference", reference).maybeSingle();
  if (!attempt || attempt.status === "paid") return new Response("Event received", { status: 200 });
  const { data: installment } = await admin.from("service_quote_installments")
    .select("id,status,paystack_reference").eq("id", attempt.installment_id).maybeSingle();
  if (!installment || installment.status === "paid" || installment.paystack_reference !== reference) return new Response("Event received", { status: 200 });

  if (eventName === "charge.failed" || eventName === "transaction.failed") {
    const { error: attemptError } = await admin.from("service_quote_payment_attempts").update({
      status: "failed",
      gateway_response: String(event.data?.gateway_response ?? "Paystack reported a failed charge").slice(0, 200),
    }).eq("id", attempt.id).eq("status", "pending");
    const { error: installmentError } = await admin.from("service_quote_installments").update({ status: "failed" }).eq("id", installment.id).eq("status", "pending");
    if (attemptError || installmentError) return new Response("Temporary processing failure", { status: 500 });
    return new Response("Failure recorded", { status: 200 });
  }

  try {
    const verified = await verifyPaystack(reference, attempt.amount_kes);
    if (!verified.success) {
      if (verified.status === "success") {
        const { error: attemptReviewError } = await admin.from("service_quote_payment_attempts").update({
          status: "review_required",
          gateway_response: "Payment verification mismatch: expected KES " + attempt.amount_kes + " but Paystack returned " + verified.currency + " " + verified.amount
        }).eq("id", attempt.id);
        const { error: installmentReviewError } = await admin.from("service_quote_installments").update({ status: "review_required" }).eq("id", installment.id);
        if (attemptReviewError || installmentReviewError) return new Response("Temporary processing failure", { status: 500 });
        return new Response("Payment requires manual review", { status: 200 });
      }
      return new Response("Payment not verified", { status: 202 });
    }
    const paidAt = verified.paidAt ?? new Date().toISOString();
    const { error: attemptError } = await admin.from("service_quote_payment_attempts").update({
      status: "paid",
      paid_at: paidAt,
      transaction_id: verified.transactionId,
      channel: verified.channel,
      receipt_number: verified.receiptNumber,
      gateway_response: verified.gatewayResponse,
    }).eq("id", attempt.id);
    const { error } = await admin.from("service_quote_installments").update({
      status: "paid",
      paid_at: paidAt,
    }).eq("id", installment.id).neq("status", "paid");
    if (attemptError || error) {
      console.error("Could not persist verified Paystack payment", attemptError || error);
      return new Response("Temporary processing failure", { status: 500 });
    }
    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error("Paystack webhook verification failed", error);
    return new Response("Temporary verification failure", { status: 500 });
  }
});

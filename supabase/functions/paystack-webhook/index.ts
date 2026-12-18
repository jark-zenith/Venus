import { paystackTestSecret, serviceClient, validPaystackWebhook, verifyPaystack } from "../_shared/quote-payments.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const rawBody = new Uint8Array(await req.arrayBuffer());
  if (!await validPaystackWebhook(req, rawBody)) {
    return new Response("Invalid webhook signature", { status: 401 });
  }

  let event: { event?: string; data?: { reference?: string; gateway_response?: string } };
  try { event = JSON.parse(new TextDecoder().decode(rawBody)); } catch { return new Response("Invalid JSON", { status: 400 }); }
  const eventName = String(event.event ?? "");
  const successEvent = ["charge.success", "transaction.success"].includes(eventName);
  const failureEvent = ["charge.failed", "transaction.failed"].includes(eventName);
  if (!successEvent && !failureEvent) return new Response("Event received", { status: 200 });

  const reference = String(event.data?.reference ?? "");
  if (/^VENUSM-[A-Za-z0-9-]{20,80}$/.test(reference)) {
    const admin = serviceClient();
    const { data: attempt, error: attemptLookupError } = await admin.from("movie_shop_payment_attempts")
      .select("id,order_id,amount_kes,status").eq("reference", reference).maybeSingle();
    if (attemptLookupError) return new Response("Temporary processing failure", { status: 500 });
    if (!attempt) return new Response("Event received", { status: 200 });

    const { data: order, error: orderLookupError } = await admin.from("movie_shop_orders")
      .select("id,status,test_mode,payment_reference").eq("id", attempt.order_id).maybeSingle();
    if (orderLookupError) return new Response("Temporary processing failure", { status: 500 });
    if (!order) return new Response("Movie order not found", { status: 500 });
    if (order.status === "paid") return new Response("Already reconciled", { status: 200 });
    if (order.payment_reference !== reference) return new Response("Event received", { status: 200 });
    if (attempt.status === "paid") return new Response("Already reconciled", { status: 200 });
    if (attempt.status === "review_required") return new Response("Payment requires manual review", { status: 200 });

    if (failureEvent) {
      const { error: attemptError } = await admin.from("movie_shop_payment_attempts").update({
        status: "failed",
        gateway_response: String(event.data?.gateway_response ?? "Paystack reported a failed charge").slice(0, 200),
      }).eq("id", attempt.id).eq("status", "pending");
      if (attemptError) return new Response("Temporary processing failure", { status: 500 });
      const { error: orderError } = await admin.from("movie_shop_orders").update({ status: "failed" })
        .eq("id", order.id).neq("status", "paid");
      if (orderError) return new Response("Temporary processing failure", { status: 500 });
      return new Response("Movie payment failure recorded", { status: 200 });
    }

    const testSecret = order.test_mode ? paystackTestSecret() : undefined;
    if (order.test_mode && !testSecret) return new Response("Test payment key is not configured", { status: 500 });
    try {
      const verified = await verifyPaystack(reference, attempt.amount_kes, testSecret ?? undefined);
      if (!verified.success) {
        if (verified.status === "success") {
          const note = "Paystack amount or currency did not match the stored order.";
          const { error: attemptError } = await admin.from("movie_shop_payment_attempts")
            .update({ status: "review_required", gateway_response: note }).eq("id", attempt.id);
          if (attemptError) return new Response("Temporary processing failure", { status: 500 });
          const { error: orderError } = await admin.from("movie_shop_orders").update({ status: "review_required" })
            .eq("id", order.id).neq("status", "paid");
          if (orderError) return new Response("Temporary processing failure", { status: 500 });
          return new Response("Movie payment requires manual review", { status: 200 });
        }
        return new Response("Payment not yet verified", { status: 500 });
      }

      const paidAt = verified.paidAt ?? new Date().toISOString();
      const { error: attemptError } = await admin.from("movie_shop_payment_attempts").update({
        status: "paid", paid_at: paidAt, transaction_id: verified.transactionId,
        channel: verified.channel, receipt_number: verified.receiptNumber,
        gateway_response: verified.gatewayResponse,
      }).eq("id", attempt.id).in("status", ["pending", "failed"]);
      if (attemptError) return new Response("Temporary processing failure", { status: 500 });
      const { error: orderError } = await admin.from("movie_shop_orders").update({ status: "paid", paid_at: paidAt, fulfillment_status: "awaiting_delivery" })
        .eq("id", order.id).neq("status", "paid");
      if (orderError) return new Response("Temporary processing failure", { status: 500 });
      return new Response("Movie payment recorded", { status: 200 });
    } catch (error) {
      console.error("Movie Shop webhook verification failed", error);
      return new Response("Temporary verification failure", { status: 500 });
    }
  }

  if (!/^VENUSQ-[A-Za-z0-9-]{20,80}$/.test(reference)) return new Response("Event received", { status: 200 });

  const admin = serviceClient();
  const { data: attempt, error: attemptLookupError } = await admin.from("service_quote_payment_attempts")
    .select("id,installment_id,amount_kes,status").eq("reference", reference).maybeSingle();
  if (attemptLookupError) return new Response("Temporary processing failure", { status: 500 });
  if (!attempt) return new Response("Event received", { status: 200 });

  const { data: installment, error: installmentLookupError } = await admin.from("service_quote_installments")
    .select("id,status,paystack_reference").eq("id", attempt.installment_id).maybeSingle();
  if (installmentLookupError) return new Response("Temporary processing failure", { status: 500 });
  if (!installment) return new Response("Installment not found", { status: 500 });
  if (installment.status === "paid") return new Response("Already reconciled", { status: 200 });
  if (installment.paystack_reference !== reference) return new Response("Event received", { status: 200 });
  if (installment.status === "review_required") return new Response("Payment requires manual review", { status: 200 });
  if (attempt.status === "review_required") {
    const { error } = await admin.from("service_quote_installments").update({ status: "review_required" })
      .eq("id", installment.id).neq("status", "paid");
    if (error) return new Response("Temporary processing failure", { status: 500 });
    return new Response("Payment review state reconciled", { status: 200 });
  }

  if (failureEvent) {
    if (attempt.status === "failed") {
      const { error } = await admin.from("service_quote_installments").update({ status: "failed" })
        .eq("id", installment.id).eq("status", "pending");
      if (error) return new Response("Temporary processing failure", { status: 500 });
      return new Response("Failure reconciled", { status: 200 });
    }
    if (attempt.status !== "pending") return new Response("Event received", { status: 200 });
    const { error: attemptError } = await admin.from("service_quote_payment_attempts").update({
      status: "failed",
      gateway_response: String(event.data?.gateway_response ?? "Paystack reported a failed charge").slice(0, 200),
    }).eq("id", attempt.id).eq("status", "pending");
    if (attemptError) return new Response("Temporary processing failure", { status: 500 });
    const { error: installmentError } = await admin.from("service_quote_installments").update({ status: "failed" })
      .eq("id", installment.id).eq("status", "pending");
    if (installmentError) return new Response("Temporary processing failure", { status: 500 });
    return new Response("Failure recorded", { status: 200 });
  }

  // A previous delivery may have saved the verified attempt but failed to save
  // the installment. Re-verify and reconcile the installment on every retry.
  if (!["pending", "failed", "paid"].includes(attempt.status)) return new Response("Event received", { status: 200 });

  const testSecret = paystackTestSecret();
  if (!testSecret) return new Response("Paystack test mode is not configured", { status: 500 });

  try {
    const verified = await verifyPaystack(reference, attempt.amount_kes, testSecret);
    if (!verified.success) {
      if (verified.status === "success") {
        const message = "Payment verification mismatch: expected KES " + attempt.amount_kes + " but Paystack returned " + verified.currency + " " + verified.amount;
        const { error: attemptError } = await admin.from("service_quote_payment_attempts").update({
          status: "review_required",
          gateway_response: message,
        }).eq("id", attempt.id);
        if (attemptError) return new Response("Temporary processing failure", { status: 500 });
        const { error: installmentError } = await admin.from("service_quote_installments").update({ status: "review_required" })
          .eq("id", installment.id).neq("status", "paid");
        if (installmentError) return new Response("Temporary processing failure", { status: 500 });
        return new Response("Payment requires manual review", { status: 200 });
      }
      return new Response("Payment not yet verified", { status: 500 });
    }

    const paidAt = verified.paidAt ?? new Date().toISOString();
    if (attempt.status !== "paid") {
      const { error: attemptError } = await admin.from("service_quote_payment_attempts").update({
        status: "paid",
        paid_at: paidAt,
        transaction_id: verified.transactionId,
        channel: verified.channel,
        receipt_number: verified.receiptNumber,
        gateway_response: verified.gatewayResponse,
      }).eq("id", attempt.id).in("status", ["pending", "failed"]);
      if (attemptError) {
        console.error("Could not persist verified Paystack payment attempt", attemptError);
        return new Response("Temporary processing failure", { status: 500 });
      }
    }

    const { error: installmentError } = await admin.from("service_quote_installments").update({
      status: "paid",
      paid_at: paidAt,
    }).eq("id", installment.id).neq("status", "paid");
    if (installmentError) {
      console.error("Could not persist verified Paystack installment", installmentError);
      return new Response("Temporary processing failure", { status: 500 });
    }
    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error("Paystack webhook verification failed", error);
    return new Response("Temporary verification failure", { status: 500 });
  }
});

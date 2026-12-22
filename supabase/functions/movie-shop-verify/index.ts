import { corsHeaders, json, serviceClient, userClient, verifyPaystack } from "../_shared/quote-payments.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  const user = userClient(req);
  const { data: authData, error: authError } = await user.auth.getUser();
  const actor = authData?.user;
  if (authError || !actor) return json(req, { error: "authentication_required" }, 401);

  let body: { reference?: string };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const reference = String(body.reference ?? "");
  if (!/^VENUSM-[A-Za-z0-9-]{20,80}$/.test(reference)) return json(req, { error: "invalid_reference" }, 400);

  const admin = serviceClient();
  const { data: order, error: orderError } = await admin.from("movie_shop_orders")
    .select("id,user_id,status,test_mode,payment_reference,amount_kes,product_title,customer_email,created_at,delivery_due_at,fulfillment_status")
    .eq("payment_reference", reference).eq("user_id", actor.id).maybeSingle();
  if (orderError) return json(req, { error: "could_not_load_order" }, 500);
  if (!order) return json(req, { error: "order_not_found" }, 404);
  if (order.status === "paid") return json(req, {
    status: "paid", amount_kes: order.amount_kes, product_title: order.product_title,
    customer_email: order.customer_email, created_at: order.created_at,
    delivery_due_at: order.delivery_due_at,
    fulfillment_status: order.test_mode ? "blocked_pending_rights" : order.fulfillment_status,
    test_mode: order.test_mode,
  });

  const { data: attempt, error: attemptError } = await admin.from("movie_shop_payment_attempts")
    .select("id,amount_kes,status").eq("order_id", order.id).eq("reference", reference).maybeSingle();
  if (attemptError || !attempt) return json(req, { error: "payment_attempt_not_found" }, 404);
  const secret = order.test_mode
    ? (Deno.env.get("PAYSTACK_TEST_SECRET_KEY") ?? Deno.env.get("PAYSTACK_SECRET_KEY") ?? "")
    : (Deno.env.get("PAYSTACK_SECRET_KEY") ?? "");
  if (order.test_mode && !secret.startsWith("sk_test_")) return json(req, { error: "paystack_test_mode_not_configured" }, 503);
  if (!secret) return json(req, { error: "payment_not_configured" }, 503);

  try {
    const verified = await verifyPaystack(reference, attempt.amount_kes, secret);
    if (verified.success) {
      const paidAt = verified.paidAt ?? new Date().toISOString();
      const { error: attemptUpdateError } = await admin.from("movie_shop_payment_attempts").update({
        status: "paid", paid_at: paidAt, transaction_id: verified.transactionId,
        channel: verified.channel, receipt_number: verified.receiptNumber,
        gateway_response: verified.gatewayResponse,
      }).eq("id", attempt.id).in("status", ["pending", "failed"]);
      if (attemptUpdateError) return json(req, { error: "could_not_record_payment" }, 500);
      const fulfillmentStatus = order.test_mode ? "blocked_pending_rights" : "awaiting_delivery";
      const { error: orderUpdateError } = await admin.from("movie_shop_orders")
        .update({ status: "paid", paid_at: paidAt, fulfillment_status: fulfillmentStatus })
        .eq("id", order.id).neq("status", "paid");
      if (orderUpdateError) return json(req, { error: "could_not_complete_order" }, 500);
      return json(req, {
        status: "paid", amount_kes: order.amount_kes, product_title: order.product_title,
        customer_email: order.customer_email, created_at: order.created_at,
        delivery_due_at: order.delivery_due_at, fulfillment_status: fulfillmentStatus,
        test_mode: order.test_mode,
      });
    }
    if (verified.status === "success") {
      const note = "Paystack amount or currency did not match the stored order.";
      await admin.from("movie_shop_payment_attempts").update({ status: "review_required", gateway_response: note }).eq("id", attempt.id);
      await admin.from("movie_shop_orders").update({ status: "review_required" }).eq("id", order.id).neq("status", "paid");
      return json(req, { status: "review_required", message: "Payment needs manual review." }, 409);
    }
    if (["failed", "abandoned"].includes(verified.status)) {
      await admin.from("movie_shop_payment_attempts").update({ status: "failed", gateway_response: verified.gatewayResponse }).eq("id", attempt.id);
      await admin.from("movie_shop_orders").update({ status: "failed" }).eq("id", order.id).neq("status", "paid");
      return json(req, { status: "failed", message: "Paystack did not confirm the payment." }, 402);
    }
    return json(req, { status: "pending", message: "Payment is still being confirmed." }, 202);
  } catch (error) {
    console.error("Movie Shop Paystack verification failed", error);
    return json(req, { error: "payment_verification_failed" }, 502);
  }
});
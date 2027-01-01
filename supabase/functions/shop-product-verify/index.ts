import { corsHeaders, json, serviceClient, userClient } from "../_shared/quote-payments.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  const user = userClient(req);
  const { data: authData, error: authError } = await user.auth.getUser();
  const actor = authData?.user;
  if (authError || !actor || actor.is_anonymous) return json(req, { error: "authentication_required" }, 401);
  let body: { reference?: string };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const reference = String(body.reference ?? "");
  if (!/^VENUSS-[A-Za-z0-9-]{20,80}$/.test(reference)) return json(req, { error: "invalid_reference" }, 400);
  const admin = serviceClient();
  const { data: order, error: orderError } = await admin.from("shop_orders")
    .select("id,user_id,status,amount_kes,unit_price_kes,product_title,quantity,customer_email,customer_phone,delivery_location,fulfillment_status,created_at,paid_at,delivered_at")
    .eq("payment_reference", reference).eq("user_id", actor.id).maybeSingle();
  if (orderError) return json(req, { error: "could_not_load_order" }, 500);
  if (!order) return json(req, { error: "order_not_found" }, 404);
  const { data: attempt, error: attemptError } = await admin.from("shop_payment_attempts")
    .select("status,receipt_number,phone_last4,paid_at").eq("order_id", order.id).eq("reference", reference).maybeSingle();
  if (attemptError || !attempt) return json(req, { error: "payment_attempt_not_found" }, 404);
  const { data: orderItems, error: itemsError } = await admin.from("shop_order_items")
    .select("product_id,product_title,quantity,unit_price_kes,line_total_kes")
    .eq("order_id", order.id).order("created_at", { ascending: true });
  if (itemsError) return json(req, { error: "could_not_load_order_items" }, 500);
  const itemDetails = orderItems?.length ? orderItems : [{
    product_id: null, product_title: order.product_title, quantity: order.quantity,
    unit_price_kes: order.unit_price_kes, line_total_kes: order.unit_price_kes * order.quantity,
  }];
  let orderStatus = order.status;
  let paidAt = order.paid_at;
  if (attempt.status === "paid" && order.status === "pending") {
    paidAt = attempt.paid_at ?? new Date().toISOString();
    const { error: reconcileError } = await admin.from("shop_orders").update({
      status: "paid", paid_at: paidAt, fulfillment_status: "pending_stock_confirmation", updated_at: paidAt,
    }).eq("id", order.id).eq("status", "pending");
    if (reconcileError) return json(req, { error: "could_not_reconcile_paid_order" }, 500);
    orderStatus = "paid";
  }
  const details = { amount_kes: order.amount_kes, product_title: order.product_title, quantity: order.quantity, items: itemDetails,
    fulfillment_status: order.fulfillment_status, created_at: order.created_at, paid_at: paidAt,
    receipt_number: attempt.receipt_number, phone_last4: attempt.phone_last4 };
  if (orderStatus === "paid" && attempt.status === "paid") return json(req, {
    status: "paid", ...details, message: "M-Pesa payment confirmed. Venus will confirm stock and contact you about delivery.",
  });
  if (order.status === "review_required" || attempt.status === "review_required") return json(req, {
    status: "review_required", ...details, message: "Payment details need manual review. Contact Venus before trying again.",
  });
  if (order.status === "failed" || attempt.status === "failed") return json(req, {
    status: "failed", ...details, message: "M-Pesa did not confirm this payment. You can start a new attempt.",
  });
  if (attempt.status === "awaiting_confirmation") return json(req, {
    status: "awaiting_confirmation", ...details, message: "We've received your M-Pesa payment and are confirming it. No need to pay again.",
  }, 202);
  return json(req, { status: "pending", ...details, message: "Waiting for Safaricom's M-Pesa callback confirmation." }, 202);
});

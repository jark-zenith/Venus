import { corsHeaders, json, serviceClient, userClient } from "../_shared/quote-payments.ts";
import { MpesaError, normalizeMsisdn, startBuyGoodsStkPush } from "../_shared/mpesa.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  const user = userClient(req);
  const { data: authData, error: authError } = await user.auth.getUser();
  const actor = authData?.user;
  if (authError || !actor || actor.is_anonymous) return json(req, { error: "authentication_required" }, 401);

  let body: { product_id?: string; customer_name?: string; customer_email?: string; customer_phone?: string; delivery_location?: string; quantity?: number };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const productId = String(body.product_id ?? "");
  const name = String(body.customer_name ?? "").trim();
  const email = String(body.customer_email ?? "").trim().toLowerCase();
  const location = String(body.delivery_location ?? "").trim().slice(0, 160);
  const quantity = Number(body.quantity ?? 1);
  if (!/^[0-9a-f-]{36}$/i.test(productId)) return json(req, { error: "invalid_product" }, 400);
  if (!name || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return json(req, { error: "invalid_customer_details" }, 400);
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) return json(req, { error: "invalid_quantity" }, 400);
  const phone = normalizeMsisdn(String(body.customer_phone ?? ""));
  if (!phone) return json(req, { error: "invalid_customer_phone", message: "Enter a valid Kenyan M-Pesa number." }, 400);
  const phoneE164 = "+" + phone;
  const admin = serviceClient();

  const { data: product, error: productError } = await admin.from("shop_products")
    .select("id,title,venus_price_kes,condition,is_published").eq("id", productId).maybeSingle();
  if (productError) return json(req, { error: "could_not_load_product" }, 500);
  if (!product || !product.is_published) return json(req, { error: "product_not_available" }, 404);
  const unitPrice = Number(product.venus_price_kes);
  if (!Number.isSafeInteger(unitPrice) || unitPrice < 1) {
    return json(req, { error: "product_price_not_published", message: "This product's price is not published yet. Request a quotation from Venus." }, 409);
  }
  if (product.condition === "confirm") {
    return json(req, { error: "product_condition_not_confirmed", message: "Venus must confirm this product's condition before direct checkout. Request a quotation for now." }, 409);
  }
  const amountKes = unitPrice * quantity;
  if (!Number.isSafeInteger(amountKes) || amountKes < 1 || amountKes > 250000) return json(req, { error: "mpesa_amount_limit", message: "The item total must be between KSh 1 and KSh 250,000. Contact Venus for a split order." }, 400);
  const { data: provider, error: providerError } = await admin.from("payment_provider_settings")
    .select("enabled").eq("provider", "mpesa").maybeSingle();
  if (providerError) return json(req, { error: "could_not_check_payment_provider" }, 500);
  if (provider?.enabled !== true) return json(req, { error: "mpesa_provider_disabled" }, 503);

  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: existing, error: existingError } = await admin.from("shop_orders")
    .select("id,payment_reference").eq("user_id", actor.id).eq("product_id", product.id)
    .eq("customer_email", email).eq("customer_phone", phoneE164).eq("status", "pending")
    .gte("created_at", since).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (existingError) return json(req, { error: "could_not_check_existing_order" }, 500);
  if (existing) {
    const { data: oldAttempt, error: oldAttemptError } = await admin.from("shop_payment_attempts")
      .select("status,checkout_request_id,phone_last4,paid_at,receipt_number").eq("order_id", existing.id).eq("reference", existing.payment_reference).maybeSingle();
    if (oldAttemptError) return json(req, { error: "could_not_check_existing_payment" }, 500);
    if (!oldAttempt) return json(req, { error: "legacy_payment_requires_review", message: "Your previous order needs manual reconciliation before another payment can start." }, 409);
    if (oldAttempt.status === "paid") {
      const paidAt = oldAttempt.paid_at ?? new Date().toISOString();
      const { error: reconcileError } = await admin.from("shop_orders").update({
        status: "paid", paid_at: paidAt, fulfillment_status: "pending_stock_confirmation", updated_at: paidAt,
      }).eq("id", existing.id).eq("status", "pending");
      if (reconcileError) return json(req, { error: "could_not_reconcile_paid_order" }, 500);
      return json(req, { status: "paid", order_id: existing.id, reference: existing.payment_reference,
        amount_kes: amountKes, receipt_number: oldAttempt.receipt_number,
        message: "M-Pesa payment was already confirmed. Venus will confirm stock and contact you about delivery." });
    }
    if (oldAttempt.status === "review_required") return json(req, { error: "payment_review_required", message: "Your previous payment needs manual review. Contact Venus before trying again." }, 409);
    if (oldAttempt.status === "pending" && oldAttempt.checkout_request_id) return json(req, {
      status: "pending", order_id: existing.id, reference: existing.payment_reference, amount_kes: amountKes,
      phone_last4: oldAttempt.phone_last4, message: "An M-Pesa prompt is already active for this order. Complete it or check its status before trying again.",
    }, 202);
    if (oldAttempt.status === "pending") return json(req, { error: "checkout_initializing", message: "Your previous M-Pesa request is still being prepared. Retry shortly." }, 409);
    if (oldAttempt.status !== "failed" && oldAttempt.status !== "abandoned") {
      return json(req, { error: "payment_review_required", message: "Your previous payment needs manual review. Contact Venus before trying again." }, 409);
    }
    const { error: failOrderError } = await admin.from("shop_orders").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", existing.id).eq("status", "pending");
    if (failOrderError) return json(req, { error: "could_not_close_previous_order" }, 500);
  }

  const reference = "VENUSS-" + crypto.randomUUID().replace(/-/g, "");
  const { data: order, error: orderError } = await admin.from("shop_orders").insert({
    product_id: product.id, user_id: actor.id, product_title: product.title, quantity,
    unit_price_kes: unitPrice, amount_kes: amountKes, delivery_fee_kes: 0,
    customer_name: name, customer_email: email, customer_phone: phoneE164, delivery_location: location || null,
    status: "pending", fulfillment_status: "pending_stock_confirmation", payment_reference: reference, test_mode: false,
  }).select("id,created_at").single();
  if (orderError || !order) return json(req, { error: "could_not_create_order" }, 500);
  const { data: attempt, error: attemptError } = await admin.from("shop_payment_attempts").insert({
    order_id: order.id, provider: "mpesa", reference, amount_kes: amountKes, currency: "KES",
    status: "pending", phone_last4: phone.slice(-4),
  }).select("id").single();
  if (attemptError || !attempt) {
    await admin.from("shop_orders").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", order.id);
    return json(req, { error: "could_not_create_payment_attempt" }, 500);
  }
  try {
    const stk = await startBuyGoodsStkPush({
      amountKes, phone, accountReference: "VENUSS" + order.id.replace(/-/g, "").slice(0, 6), transactionDesc: "VENUS SHOP",
    });
    const { error: saveError } = await admin.from("shop_payment_attempts").update({
      checkout_request_id: stk.checkoutRequestId, merchant_request_id: stk.merchantRequestId,
      phone_last4: stk.phoneLast4, gateway_response: "M-Pesa STK prompt sent",
    }).eq("id", attempt.id).eq("status", "pending");
    if (saveError) throw new Error("Could not save the M-Pesa payment request.");
    return json(req, { status: "pending", order_id: order.id, reference, amount_kes: amountKes, quantity,
      phone_last4: stk.phoneLast4, message: "M-Pesa prompt sent. Enter your PIN. Product price is charged now; delivery is quoted separately." }, 202);
  } catch (error) {
    const message = String(error instanceof Error ? error.message : "M-Pesa initialization failed").slice(0, 220);
    await admin.from("shop_payment_attempts").update({ status: "failed", gateway_response: message }).eq("id", attempt.id);
    await admin.from("shop_orders").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", order.id).eq("status", "pending");
    const status = error instanceof MpesaError ? error.status : 502;
    return json(req, { error: "mpesa_initialization_failed", message,
      ...(error instanceof MpesaError && error.issues.length ? { providerIssues: error.issues } : {}) }, status);
  }
});

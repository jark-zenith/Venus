import { corsHeaders, json, serviceClient, userClient } from "../_shared/quote-payments.ts";
import { MpesaError, normalizeMsisdn, startBuyGoodsStkPush } from "../_shared/mpesa.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  const user = userClient(req);
  const { data: authData, error: authError } = await user.auth.getUser();
  const actor = authData?.user;
  if (authError || !actor || actor.is_anonymous) return json(req, { error: "authentication_required" }, 401);

  let body: { product_id?: string; customer_email?: string; customer_whatsapp?: string };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const productId = String(body.product_id ?? "");
  const email = String(body.customer_email ?? "").trim().toLowerCase();
  if (!/^[0-9a-f-]{36}$/i.test(productId)) return json(req, { error: "invalid_product" }, 400);
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(req, { error: "invalid_customer_email" }, 400);
  const phone = normalizeMsisdn(String(body.customer_whatsapp ?? ""));
  if (!phone) return json(req, { error: "invalid_customer_whatsapp", message: "Enter a valid Kenyan M-Pesa number, such as 0712345678." }, 400);
  const phoneE164 = "+" + phone;
  const admin = serviceClient();

  const { data: product, error: productError } = await admin.from("movie_shop_products")
    .select("id,title,product_type,price_kes,is_published,is_test_only,rights_confirmed")
    .eq("id", productId).maybeSingle();
  if (productError) return json(req, { error: "could_not_load_product" }, 500);
  if (!product || !product.is_published || product.is_test_only || product.rights_confirmed !== true) {
    return json(req, { error: "product_not_available" }, 404);
  }
  const amountKes = Number(product.price_kes);
  if (!Number.isSafeInteger(amountKes) || amountKes < 3 || amountKes > 250000) return json(req, { error: "invalid_movie_price" }, 409);
  const { data: provider, error: providerError } = await admin.from("payment_provider_settings")
    .select("enabled").eq("provider", "mpesa").maybeSingle();
  if (providerError) return json(req, { error: "could_not_check_payment_provider" }, 500);
  if (provider?.enabled !== true) return json(req, { error: "mpesa_provider_disabled" }, 503);

  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: recentExisting, error: existingError } = await admin.from("movie_shop_orders")
    .select("id,payment_reference").eq("user_id", actor.id).eq("product_id", product.id)
    .eq("customer_email", email).eq("customer_whatsapp", phoneE164).eq("status", "pending")
    .gte("created_at", since).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (existingError) return json(req, { error: "could_not_check_existing_order" }, 500);
  let existing = recentExisting;
  if (!existing) {
    // awaiting_confirmation can last for the full 24-hour reconcile window, so
    // this lookup is not limited to the 10-minute pending-order reuse window.
    const { data: awaitingOrders, error: awaitingError } = await admin.from("movie_shop_orders")
      .select("id,payment_reference").eq("user_id", actor.id).eq("product_id", product.id)
      .eq("customer_email", email).eq("customer_whatsapp", phoneE164).eq("status", "pending")
      .order("created_at", { ascending: false });
    if (awaitingError) return json(req, { error: "could_not_check_existing_order" }, 500);
    for (const order of awaitingOrders ?? []) {
      const { data: attempt } = await admin.from("movie_shop_payment_attempts")
        .select("status").eq("order_id", order.id).eq("reference", order.payment_reference).maybeSingle();
      if (attempt?.status === "awaiting_confirmation") { existing = order; break; }
    }
  }
  if (existing) {
    const { data: oldAttempt, error: oldAttemptError } = await admin.from("movie_shop_payment_attempts")
      .select("status,checkout_request_id,phone_last4,paid_at,receipt_number").eq("order_id", existing.id).eq("reference", existing.payment_reference).maybeSingle();
    if (oldAttemptError) return json(req, { error: "could_not_check_existing_payment" }, 500);
    if (!oldAttempt) return json(req, { error: "legacy_payment_requires_review", message: "Your previous order needs manual reconciliation before another payment can start." }, 409);
    if (oldAttempt.status === "paid") {
      const paidAt = oldAttempt.paid_at ?? new Date().toISOString();
      const { error: reconcileError } = await admin.from("movie_shop_orders").update({
        status: "paid", paid_at: paidAt, fulfillment_status: "awaiting_delivery",
      }).eq("id", existing.id).eq("status", "pending").eq("test_mode", false);
      if (reconcileError) return json(req, { error: "could_not_reconcile_paid_order" }, 500);
      return json(req, { status: "paid", order_id: existing.id, reference: existing.payment_reference,
        amount_kes: amountKes, receipt_number: oldAttempt.receipt_number,
        message: "M-Pesa payment was already confirmed. Your order is queued for email delivery." });
    }
    if (oldAttempt.status === "review_required") return json(req, { error: "payment_review_required", message: "Your previous payment needs manual review. Contact Venus before trying again." }, 409);
    if (oldAttempt.status === "awaiting_confirmation") {
      return json(req, { status: "awaiting_confirmation", order_id: existing.id, reference: existing.payment_reference,
        amount_kes: amountKes, phone_last4: oldAttempt.phone_last4,
        message: "We've received your M-Pesa payment and are confirming it. No need to pay again." }, 202);
    }
    if (oldAttempt.status === "pending" && oldAttempt.checkout_request_id) {
      return json(req, { status: "pending", order_id: existing.id, reference: existing.payment_reference,
        amount_kes: amountKes, phone_last4: oldAttempt.phone_last4,
        message: "An M-Pesa prompt is already active for this order. Complete it or check its status before trying again." }, 202);
    }
    if (oldAttempt.status === "pending") return json(req, { error: "checkout_initializing", message: "Your previous M-Pesa request is still being prepared. Retry shortly." }, 409);
    if (oldAttempt.status !== "failed" && oldAttempt.status !== "abandoned") {
      return json(req, { error: "payment_review_required", message: "Your previous payment needs manual review. Contact Venus before trying again." }, 409);
    }
    const { error: failOrderError } = await admin.from("movie_shop_orders").update({ status: "failed" }).eq("id", existing.id).eq("status", "pending");
    if (failOrderError) return json(req, { error: "could_not_close_previous_order" }, 500);
  }

  const reference = "VENUSM-" + crypto.randomUUID().replace(/-/g, "");
  const { data: order, error: orderError } = await admin.from("movie_shop_orders").insert({
    product_id: product.id, user_id: actor.id, customer_email: email, customer_whatsapp: phoneE164,
    product_title: product.title, product_type: product.product_type, amount_kes: amountKes,
    status: "pending", test_mode: false, payment_reference: reference, fulfillment_status: "blocked_pending_rights",
  }).select("id,created_at,delivery_due_at").single();
  if (orderError || !order) return json(req, { error: "could_not_create_order" }, 500);
  const { data: attempt, error: attemptError } = await admin.from("movie_shop_payment_attempts").insert({
    order_id: order.id, provider: "mpesa", reference, amount_kes: amountKes, currency: "KES",
    status: "pending", phone_last4: phone.slice(-4),
  }).select("id").single();
  if (attemptError || !attempt) {
    await admin.from("movie_shop_orders").update({ status: "failed" }).eq("id", order.id);
    return json(req, { error: "could_not_create_payment_attempt" }, 500);
  }
  try {
    const stk = await startBuyGoodsStkPush({
      amountKes, phone, accountReference: "VENUSM" + order.id.replace(/-/g, "").slice(0, 6), transactionDesc: "VENUS MOVIE",
    });
    const { error: saveError } = await admin.from("movie_shop_payment_attempts").update({
      checkout_request_id: stk.checkoutRequestId, merchant_request_id: stk.merchantRequestId,
      phone_last4: stk.phoneLast4, gateway_response: "M-Pesa STK prompt sent",
    }).eq("id", attempt.id).eq("status", "pending");
    if (saveError) throw new Error("Could not save the M-Pesa payment request.");
    return json(req, { status: "pending", order_id: order.id, reference, amount_kes: amountKes, currency: "KES",
      phone_last4: stk.phoneLast4, customer_email: email, created_at: order.created_at, delivery_due_at: order.delivery_due_at,
      message: "M-Pesa prompt sent. Enter your PIN on your phone. After payment is confirmed, your movie order enters the email delivery queue." }, 202);
  } catch (error) {
    const message = String(error instanceof Error ? error.message : "M-Pesa initialization failed").slice(0, 220);
    await admin.from("movie_shop_payment_attempts").update({ status: "failed", gateway_response: message }).eq("id", attempt.id);
    await admin.from("movie_shop_orders").update({ status: "failed" }).eq("id", order.id).eq("status", "pending");
    const status = error instanceof MpesaError ? error.status : 502;
    return json(req, { error: "mpesa_initialization_failed", message,
      ...(error instanceof MpesaError && error.issues.length ? { providerIssues: error.issues } : {}) }, status);
  }
});

import { corsHeaders, json, serviceClient, userClient } from "../_shared/quote-payments.ts";
import { MpesaError, mpesaConfigurationIssues, normalizeMsisdn, startBuyGoodsStkPush } from "../_shared/mpesa.ts";

type RequestedItem = { product_id?: string; quantity?: number };
type CheckoutBody = {
  items?: RequestedItem[];
  product_id?: string;
  customer_name?: string;
  customer_email?: string;
  customer_phone?: string;
  delivery_location?: string;
  expected_total_kes?: number;
  quantity?: number;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  const user = userClient(req);
  const { data: authData, error: authError } = await user.auth.getUser();
  const actor = authData?.user;
  if (authError || !actor || actor.is_anonymous) return json(req, { error: "authentication_required" }, 401);

  let body: CheckoutBody;
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const name = String(body.customer_name ?? "").trim();
  const email = String(body.customer_email ?? "").trim().toLowerCase();
  const location = String(body.delivery_location ?? "").trim().slice(0, 160);
  if (!name || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return json(req, { error: "invalid_customer_details" }, 400);
  }
  const phone = normalizeMsisdn(String(body.customer_phone ?? ""));
  if (!phone) return json(req, { error: "invalid_customer_phone", message: "Enter a valid Kenyan M-Pesa number." }, 400);
  const phoneE164 = "+" + phone;
  const requested = Array.isArray(body.items) ? body.items : body.product_id ? [{ product_id: body.product_id, quantity: body.quantity ?? 1 }] : [];
  if (requested.length < 1 || requested.length > 10) return json(req, { error: "invalid_items", message: "Choose between 1 and 10 device products." }, 400);
  const seen = new Set<string>();
  for (const item of requested) {
    const id = String(item.product_id ?? "");
    const quantity = Number(item.quantity ?? 1);
    if (!/^[0-9a-f-]{36}$/i.test(id) || seen.has(id) || !Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
      return json(req, { error: "invalid_items", message: "Each device must have a valid product and a quantity from 1 to 10." }, 400);
    }
    seen.add(id);
  }

  const admin = serviceClient();
  const { data: products, error: productsError } = await admin.from("shop_products")
    .select("id,title,venus_price_kes,condition,is_published").in("id", [...seen]);
  if (productsError) {
    console.error("[shop-product-checkout] product lookup failed", { code: productsError.code });
    return json(req, { error: "could_not_load_products" }, 500);
  }
  if (!products || products.length !== requested.length) return json(req, { error: "product_not_available" }, 404);
  const lines: Array<{ product_id: string; product_title: string; quantity: number; unit_price_kes: number; line_total_kes: number }> = [];
  for (const request of requested) {
    const product = products.find((row) => row.id === request.product_id);
    if (!product || !product.is_published) return json(req, { error: "product_not_available" }, 404);
    const unitPrice = Number(product.venus_price_kes);
    if (!Number.isSafeInteger(unitPrice) || unitPrice < 1) {
      return json(req, { error: "product_price_not_published", message: "One or more products do not have a published price. Request a quotation from Venus." }, 409);
    }
    if (product.condition === "confirm") {
      return json(req, { error: "product_condition_not_confirmed", message: "Venus must confirm the product condition before direct checkout. Request a quotation for now." }, 409);
    }
    const quantity = Number(request.quantity ?? 1);
    lines.push({ product_id: product.id, product_title: product.title, quantity, unit_price_kes: unitPrice, line_total_kes: unitPrice * quantity });
  }
  const quantityTotal = lines.reduce((sum, line) => sum + line.quantity, 0);
  if (quantityTotal > 10) return json(req, { error: "cart_quantity_limit", message: "A single device checkout can contain up to 10 units. Remove some items or submit another order." }, 400);
  const amountKes = lines.reduce((sum, line) => sum + line.line_total_kes, 0);
  if (body.expected_total_kes !== undefined && (!Number.isSafeInteger(body.expected_total_kes) || body.expected_total_kes !== amountKes)) {
    return json(req, { error: "cart_price_changed", message: "One or more device prices have changed since you added them. Refresh your cart before paying.", amount_kes: amountKes }, 409);
  }
  if (!Number.isSafeInteger(amountKes) || amountKes < 1 || amountKes > 250000) {
    return json(req, { error: "mpesa_amount_limit", message: "The device total must be between KSh 1 and KSh 250,000. Contact Venus for a split order." }, 400);
  }
  const { data: provider, error: providerError } = await admin.from("payment_provider_settings")
    .select("enabled").eq("provider", "mpesa").maybeSingle();
  if (providerError) {
    console.error("[shop-product-checkout] payment provider lookup failed", { code: providerError.code });
    return json(req, { error: "could_not_check_payment_provider" }, 500);
  }
  if (provider?.enabled !== true) {
    console.error("[shop-product-checkout] M-Pesa provider is disabled");
    return json(req, { error: "mpesa_provider_disabled", message: "M-Pesa checkout is temporarily unavailable. Please request a quotation or try again later." }, 503);
  }
  const configurationIssues = mpesaConfigurationIssues();
  if (configurationIssues.length) {
    console.error("[shop-product-checkout] M-Pesa configuration validation failed", { issues: configurationIssues });
    return json(req, { error: "mpesa_configuration_incomplete", message: "M-Pesa checkout configuration needs attention. Contact Venus support.", providerIssues: configurationIssues }, 503);
  }

  const first = lines[0];
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: recentExisting, error: existingError } = await admin.from("shop_orders")
    .select("id,payment_reference,amount_kes,quantity,product_id,status").eq("user_id", actor.id)
    .eq("product_id", first.product_id).eq("customer_email", email).eq("customer_phone", phoneE164)
    .eq("status", "pending").gte("created_at", since).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (existingError) {
    console.error("[shop-product-checkout] pending order lookup failed", { code: existingError.code });
    return json(req, { error: "could_not_check_existing_order" }, 500);
  }
  let existing = recentExisting;
  if (!existing) {
    // awaiting_confirmation can last for the full 24-hour reconcile window, so
    // this lookup is not limited to the 10-minute pending-order reuse window.
    const { data: awaitingOrders, error: awaitingError } = await admin.from("shop_orders")
      .select("id,payment_reference,amount_kes,quantity,product_id,status").eq("user_id", actor.id)
      .eq("product_id", first.product_id).eq("customer_email", email).eq("customer_phone", phoneE164)
      .eq("status", "pending").order("created_at", { ascending: false });
    if (awaitingError) return json(req, { error: "could_not_check_existing_order" }, 500);
    for (const order of awaitingOrders ?? []) {
      const { data: attempt } = await admin.from("shop_payment_attempts")
        .select("status").eq("order_id", order.id).eq("reference", order.payment_reference).maybeSingle();
      if (attempt?.status === "awaiting_confirmation") { existing = order; break; }
    }
  }
  if (existing) {
    const { data: oldAttempt, error: oldAttemptError } = await admin.from("shop_payment_attempts")
      .select("status,checkout_request_id,phone_last4,paid_at,receipt_number").eq("order_id", existing.id).eq("reference", existing.payment_reference).maybeSingle();
    if (oldAttemptError) return json(req, { error: "could_not_check_existing_payment" }, 500);
    const { data: oldLines } = await admin.from("shop_order_items").select("product_id,quantity").eq("order_id", existing.id);
    const sameLines = Array.isArray(oldLines) && oldLines.length === lines.length && lines.every((line) => oldLines.some((old) => old.product_id === line.product_id && old.quantity === line.quantity));
    const legacySingleMatch = (!oldLines || oldLines.length === 0) && lines.length === 1 && Number(existing.quantity) === lines[0].quantity;
    if (!oldAttempt) return json(req, { error: "legacy_payment_requires_review", message: "Your previous order needs manual reconciliation before another payment can start." }, 409);
    if (oldAttempt.status === "awaiting_confirmation") {
      return json(req, { status: "awaiting_confirmation", order_id: existing.id, reference: existing.payment_reference, amount_kes: existing.amount_kes,
        phone_last4: oldAttempt.phone_last4, message: "We've received your M-Pesa payment and are confirming it. No need to pay again." }, 202);
    }
    if (oldAttempt.status === "pending" && oldAttempt.checkout_request_id) {
      if (Number(existing.amount_kes) !== amountKes || (!sameLines && !legacySingleMatch)) {
        return json(req, { error: "existing_checkout_pending", message: "A different device checkout is still pending. Complete it or check its status before starting another." }, 409);
      }
      return json(req, { status: "pending", order_id: existing.id, reference: existing.payment_reference, amount_kes: existing.amount_kes,
        phone_last4: oldAttempt.phone_last4, message: "An M-Pesa prompt is already active for this device order. Complete it or check its status before trying again." }, 202);
    }
    if (oldAttempt.status === "paid") return json(req, { error: "previous_order_paid", message: "Your previous device order is already paid. Check its status before starting another order." }, 409);
    if (oldAttempt.status === "review_required") return json(req, { error: "payment_review_required", message: "Your previous payment needs manual review. Contact Venus before trying again." }, 409);
    if (oldAttempt.status !== "failed" && oldAttempt.status !== "abandoned") return json(req, { error: "payment_review_required", message: "Your previous payment needs manual review. Contact Venus before trying again." }, 409);
    const { error: closeError } = await admin.from("shop_orders").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", existing.id).eq("status", "pending");
    if (closeError) return json(req, { error: "could_not_close_previous_order" }, 500);
  }

  const reference = "VENUSS-" + crypto.randomUUID().replace(/-/g, "");
  const { data: order, error: orderError } = await admin.from("shop_orders").insert({
    product_id: first.product_id, user_id: actor.id,
    product_title: lines.length === 1 ? first.product_title : `Device order (${lines.length} products)`,
    quantity: quantityTotal, unit_price_kes: first.unit_price_kes, amount_kes: amountKes, delivery_fee_kes: 0,
    customer_name: name, customer_email: email, customer_phone: phoneE164, delivery_location: location || null,
    status: "pending", fulfillment_status: "pending_stock_confirmation", payment_reference: reference, test_mode: false,
  }).select("id").single();
  if (orderError || !order) {
    console.error("[shop-product-checkout] order insert failed", { code: orderError?.code });
    return json(req, { error: "could_not_create_order" }, 500);
  }
  const { error: linesError } = await admin.from("shop_order_items").insert(lines.map((line) => ({ ...line, order_id: order.id })));
  if (linesError) {
    console.error("[shop-product-checkout] order line insert failed", { code: linesError.code, orderId: order.id });
    await admin.from("shop_orders").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", order.id);
    return json(req, { error: "could_not_save_order_items" }, 500);
  }
  const { data: attempt, error: attemptError } = await admin.from("shop_payment_attempts").insert({
    order_id: order.id, provider: "mpesa", reference, amount_kes: amountKes, currency: "KES", status: "pending", phone_last4: phone.slice(-4),
  }).select("id").single();
  if (attemptError || !attempt) {
    console.error("[shop-product-checkout] payment attempt insert failed", { code: attemptError?.code, orderId: order.id });
    await admin.from("shop_orders").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", order.id);
    return json(req, { error: "could_not_create_payment_attempt" }, 500);
  }
  try {
    const stk = await startBuyGoodsStkPush({ amountKes, phone, accountReference: "VENUSS" + order.id.replace(/-/g, "").slice(0, 6), transactionDesc: "VENUS SHOP" });
    const { error: saveError } = await admin.from("shop_payment_attempts").update({
      checkout_request_id: stk.checkoutRequestId, merchant_request_id: stk.merchantRequestId,
      phone_last4: stk.phoneLast4, gateway_response: "M-Pesa STK prompt sent",
    }).eq("id", attempt.id).eq("status", "pending");
    if (saveError) throw new Error("Could not save the M-Pesa payment request.");
    console.info("[shop-product-checkout] STK prompt sent", { orderId: order.id, lineCount: lines.length, amountKes });
    return json(req, { status: "pending", order_id: order.id, reference, amount_kes: amountKes, quantity: quantityTotal,
      item_count: lines.length, phone_last4: stk.phoneLast4, message: "One M-Pesa prompt was sent for your device order. Enter your PIN. Delivery is quoted separately." }, 202);
  } catch (error) {
    const message = String(error instanceof Error ? error.message : "M-Pesa initialization failed").slice(0, 220);
    console.error("[shop-product-checkout] STK initialization failed", { orderId: order.id, error: message, providerIssues: error instanceof MpesaError ? error.issues : [] });
    await admin.from("shop_payment_attempts").update({ status: "failed", gateway_response: message }).eq("id", attempt.id);
    await admin.from("shop_orders").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", order.id).eq("status", "pending");
    const status = error instanceof MpesaError ? error.status : 502;
    return json(req, { error: "mpesa_initialization_failed", message,
      ...(error instanceof MpesaError && error.issues.length ? { providerIssues: error.issues } : {}) }, status);
  }
});

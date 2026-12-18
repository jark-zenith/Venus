import { corsHeaders, json, paystackTestSecret, serviceClient, siteOrigin, userClient } from "../_shared/quote-payments.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  const user = userClient(req);
  const { data: authData, error: authError } = await user.auth.getUser();
  const actor = authData?.user;
  if (authError || !actor) return json(req, { error: "authentication_required" }, 401);

  let body: { product_id?: string; customer_email?: string; customer_whatsapp?: string };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const productId = String(body.product_id ?? "");
  const customerEmail = String(body.customer_email ?? "").trim().toLowerCase();
  const customerWhatsapp = String(body.customer_whatsapp ?? "").replace(/[\s()-]/g, "");
  if (!/^[0-9a-f-]{36}$/i.test(productId)) return json(req, { error: "invalid_product" }, 400);
  if (customerEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
    return json(req, { error: "invalid_customer_email" }, 400);
  }
  if (!/^[+][1-9][0-9]{7,14}$/.test(customerWhatsapp)) {
    return json(req, { error: "invalid_customer_whatsapp" }, 400);
  }

  const admin = serviceClient();
  const { data: product, error: productError } = await admin.from("movie_shop_products")
    .select("id,slug,title,product_type,price_kes,is_published,is_test_only,rights_confirmed")
    .eq("id", productId).maybeSingle();
  if (productError) return json(req, { error: "could_not_load_product" }, 500);
  if (!product || !product.is_published) return json(req, { error: "product_not_available" }, 404);
  if (product.is_test_only) {
    return json(req, { error: "test_listing_not_for_customer_purchase" }, 403);
  }
  if (!product.rights_confirmed) return json(req, { error: "distribution_rights_not_confirmed" }, 403);

  // Hard sales switch. Movie Shop purchases stay closed until the owner has
  // confirmed distribution rights and deliberately sets this secret to "true".
  // It is independent of the per-title rights flags and the Paystack live key.
  if (Deno.env.get("MOVIE_SHOP_SALES_ENABLED") !== "true") {
    return json(req, { error: "movie_shop_sales_closed" }, 503);
  }

  // Real customer payments remain closed until the merchant has an approved Live Mode key.
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
  if (!secret.startsWith("sk_live_")) return json(req, { error: "payment_live_mode_required" }, 503);

  const reference = "VENUSM-" + crypto.randomUUID().replace(/-/g, "");
  const { data: order, error: orderError } = await admin.from("movie_shop_orders").insert({
    product_id: product.id,
    user_id: actor.id,
    customer_email: customerEmail,
    customer_whatsapp: customerWhatsapp,
    product_title: product.title,
    product_type: product.product_type,
    amount_kes: product.price_kes,
    status: "pending",
    test_mode: false,
    payment_reference: reference,
    fulfillment_status: "blocked_pending_rights",
  }).select("id,created_at,delivery_due_at").single();
  if (orderError || !order) return json(req, { error: "could_not_create_order" }, 500);

  const { data: attempt, error: attemptError } = await admin.from("movie_shop_payment_attempts").insert({
    order_id: order.id,
    reference,
    amount_kes: product.price_kes,
    currency: "KES",
    status: "pending",
  }).select("id").single();
  if (attemptError || !attempt) {
    await admin.from("movie_shop_orders").update({ status: "failed", fulfillment_status: "blocked_pending_rights" }).eq("id", order.id);
    return json(req, { error: "could_not_create_payment_attempt" }, 500);
  }

  let payload: Record<string, any> = {};
  try {
    const response = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: customerEmail,
        amount: product.price_kes * 100,
        currency: "KES",
        reference,
        callback_url: siteOrigin() + "/movie-shop",
        metadata: {
          movie_shop_order_id: order.id,
          movie_shop_product_id: product.id,
          product_title: product.title,
          customer_email: customerEmail,
          customer_whatsapp: customerWhatsapp,
          test_mode: false,
          custom_fields: [
            { display_name: "Venus product", variable_name: "venus_product", value: product.title },
            { display_name: "Delivery email", variable_name: "delivery_email", value: customerEmail },
            { display_name: "WhatsApp contact", variable_name: "customer_whatsapp", value: customerWhatsapp },
            { display_name: "Order reference", variable_name: "venus_order", value: reference },
          ],
        },
      }),
    });
    payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.status || !payload.data?.authorization_url || payload.data?.reference !== reference) {
      const message = String(payload.message ?? "Paystack initialization failed").slice(0, 200);
      await admin.from("movie_shop_payment_attempts").update({ status: "failed", gateway_response: message }).eq("id", attempt.id);
      await admin.from("movie_shop_orders").update({ status: "failed" }).eq("id", order.id);
      return json(req, { error: "paystack_initialization_failed" }, 502);
    }
  } catch (error) {
    const message = String(error instanceof Error ? error.message : "Initialization request failed").slice(0, 200);
    await admin.from("movie_shop_payment_attempts").update({ status: "failed", gateway_response: message }).eq("id", attempt.id);
    await admin.from("movie_shop_orders").update({ status: "failed" }).eq("id", order.id);
    return json(req, { error: "paystack_initialization_failed" }, 502);
  }

  const authorizationUrl = String(payload.data.authorization_url);
  const { error: saveError } = await admin.from("movie_shop_payment_attempts")
    .update({ authorization_url: authorizationUrl }).eq("id", attempt.id);
  if (saveError) return json(req, { error: "could_not_save_checkout_link" }, 500);

  return json(req, {
    status: "pending",
    order_id: order.id,
    reference,
    authorization_url: authorizationUrl,
    amount_kes: product.price_kes,
    currency: "KES",
    test_mode: false,
    customer_email: customerEmail,
    customer_whatsapp: customerWhatsapp,
    created_at: order.created_at,
    delivery_due_at: order.delivery_due_at,
  });
});
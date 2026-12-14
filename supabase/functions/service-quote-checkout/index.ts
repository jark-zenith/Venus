import { corsHeaders, json, serviceClient, sha256, siteOrigin } from "../_shared/quote-payments.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  let body: { token?: string };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const token = String(body.token ?? "");
  if (token.length < 32 || token.length > 128) return json(req, { error: "invalid_payment_link" }, 400);

  const admin = serviceClient();
  const { data: installment, error } = await admin.from("service_quote_installments")
    .select("id,service_quote_id,stage,percentage,amount_kes,status,token_expires_at,authorization_url")
    .eq("token_hash", await sha256(token)).maybeSingle();
  if (error || !installment) return json(req, { error: "invalid_or_expired_payment_link" }, 404);
  if (!installment.token_expires_at || new Date(installment.token_expires_at).getTime() <= Date.now()) {
    return json(req, { error: "payment_link_expired" }, 410);
  }
  if (installment.status === "paid") return json(req, { status: "paid", message: "This installment has already been paid." });
  if (installment.status === "review_required") return json(req, { error: "payment_review_required" }, 409);
  if (!["link_issued", "pending", "failed"].includes(installment.status)) {
    return json(req, { error: "milestone_not_payable" }, 409);
  }

  const { data: quote } = await admin.from("service_quotes")
    .select("id,quote_request_id,status").eq("id", installment.service_quote_id).maybeSingle();
  if (!quote || quote.status === "cancelled") return json(req, { error: "quote_not_payable" }, 409);
  const { data: request } = await admin.from("quote_requests")
    .select("id,name,email,service,status").eq("id", quote.quote_request_id).maybeSingle();
  if (!request || request.status !== "won") return json(req, { error: "quote_not_accepted" }, 409);

  if (installment.status === "pending" && installment.authorization_url) {
    return json(req, {
      status: "pending",
      authorization_url: installment.authorization_url,
      amount_kes: installment.amount_kes,
      percentage: installment.percentage,
      stage: installment.stage,
    });
  }

  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!secret) return json(req, { error: "payment_not_configured" }, 503);

  const reference = "VENUSQ-" + crypto.randomUUID().replace(/-/g, "");
  const callbackUrl = siteOrigin() + "/pages/quote-payment?token=" + encodeURIComponent(token);
  const { error: attemptInsertError } = await admin.from("service_quote_payment_attempts").insert({
    installment_id: installment.id,
    reference,
    amount_kes: installment.amount_kes,
    currency: "KES",
    status: "pending",
  });
  if (attemptInsertError) return json(req, { error: "could_not_create_payment_attempt" }, 500);

  const response = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
    body: JSON.stringify({
      email: request.email,
      amount: installment.amount_kes * 100,
      currency: "KES",
      reference,
      callback_url: callbackUrl,
      metadata: {
        service_quote_id: quote.id,
        quote_request_id: request.id,
        installment_id: installment.id,
        milestone: installment.stage,
        percentage: installment.percentage,
        custom_fields: [
          { display_name: "Venus service", variable_name: "venus_service", value: request.service },
          { display_name: "Payment milestone", variable_name: "milestone", value: installment.stage },
        ],
      },
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.status || !payload.data?.authorization_url || payload.data?.reference !== reference) {
    await admin.from("service_quote_payment_attempts").update({ status: "failed", gateway_response: String(payload.message ?? "Initialization failed").slice(0, 200) }).eq("reference", reference);
    await admin.from("service_quote_installments").update({ status: "failed" }).eq("id", installment.id);
    return json(req, { error: "paystack_initialization_failed" }, 502);
  }

  const { error: attemptUpdateError } = await admin.from("service_quote_payment_attempts").update({
    authorization_url: payload.data.authorization_url,
  }).eq("reference", reference);
  const { error: updateError } = await admin.from("service_quote_installments").update({
    status: "pending",
    paystack_reference: reference,
    authorization_url: payload.data.authorization_url,
  }).eq("id", installment.id);
  if (attemptUpdateError || updateError) return json(req, { error: "could_not_save_payment_reference" }, 500);

  return json(req, {
    status: "pending",
    authorization_url: payload.data.authorization_url,
    amount_kes: installment.amount_kes,
    percentage: installment.percentage,
    stage: installment.stage,
  });
});

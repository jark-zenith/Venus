import { corsHeaders, createToken, json, serviceClient, sha256, siteOrigin, userClient } from "../_shared/quote-payments.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  const user = userClient(req);
  const { data: { user: actor }, error: authError } = await user.auth.getUser();
  if (authError || !actor) return json(req, { error: "unauthorized" }, 401);
  const { data: adminRow, error: adminError } = await user.from("admin_users")
    .select("user_id").eq("user_id", actor.id).maybeSingle();
  if (adminError || !adminRow) return json(req, { error: "forbidden" }, 403);

  let body: { installment_id?: string };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const installmentId = String(body.installment_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(installmentId)) return json(req, { error: "invalid_installment" }, 400);

  const admin = serviceClient();
  const { data: installment, error } = await admin.from("service_quote_installments")
    .select("id,service_quote_id,stage,status").eq("id", installmentId).maybeSingle();
  if (error || !installment) return json(req, { error: "installment_not_found" }, 404);
  const { data: quote } = await admin.from("service_quotes")
    .select("id,quote_request_id,status").eq("id", installment.service_quote_id).maybeSingle();
  if (!quote || quote.status === "cancelled") return json(req, { error: "quote_not_payable" }, 409);
  const { data: request } = await admin.from("quote_requests")
    .select("status").eq("id", quote.quote_request_id).maybeSingle();
  if (request?.status !== "won") return json(req, { error: "quote_not_accepted" }, 409);

  if (!["due", "failed", "link_issued"].includes(installment.status)) {
    return json(req, { error: "milestone_not_due" }, 409);
  }

  const token = createToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const { error: updateError } = await admin.from("service_quote_installments").update({
    status: "link_issued",
    token_hash: await sha256(token),
    token_expires_at: expiresAt,
    paystack_reference: null,
    authorization_url: null,
  }).eq("id", installmentId);
  if (updateError) return json(req, { error: "could_not_create_payment_link" }, 500);

  return json(req, {
    checkout_url: siteOrigin() + "/pages/quote-payment?token=" + encodeURIComponent(token),
    expires_at: expiresAt,
    stage: installment.stage,
  });
});

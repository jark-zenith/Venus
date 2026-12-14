import { corsHeaders, json, serviceClient, sha256, verifyPaystack } from "../_shared/quote-payments.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  let body: { token?: string; reference?: string };
  try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
  const token = String(body.token ?? "");
  const reference = String(body.reference ?? "");
  if (token.length < 32 || token.length > 128 || !/^VENUSQ-[A-Za-z0-9-]{20,80}$/.test(reference)) {
    return json(req, { error: "invalid_payment_reference" }, 400);
  }

  const admin = serviceClient();
  const { data: installment, error } = await admin.from("service_quote_installments")
    .select("id,service_quote_id,stage,amount_kes,status,paystack_reference")
    .eq("token_hash", await sha256(token)).maybeSingle();
  if (error || !installment) return json(req, { error: "invalid_payment_link" }, 404);
  if (installment.status === "paid") return json(req, { status: "paid", message: "Payment confirmed." });
  if (installment.status !== "pending" || installment.paystack_reference !== reference) {
    return json(req, { error: "payment_reference_mismatch" }, 409);
  }

  try {
    const verified = await verifyPaystack(reference, installment.amount_kes);
    if (!verified.success) {
      if (["failed", "abandoned"].includes(verified.status)) {
        await admin.from("service_quote_installments").update({ status: "failed" }).eq("id", installment.id);
        return json(req, { status: "failed", message: "Paystack did not confirm a successful payment." }, 402);
      }
      return json(req, { status: "pending", message: "Payment is not yet confirmed." }, 202);
    }
    const { error: updateError } = await admin.from("service_quote_installments").update({
      status: "paid",
      paid_at: verified.paidAt ?? new Date().toISOString(),
    }).eq("id", installment.id).neq("status", "paid");
    if (updateError) return json(req, { error: "could_not_record_payment" }, 500);
    return json(req, { status: "paid", stage: installment.stage, message: "Payment confirmed." });
  } catch (error) {
    console.error("Paystack verification error", error);
    return json(req, { error: "verification_unavailable" }, 502);
  }
});

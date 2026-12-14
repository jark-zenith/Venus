import { json, serviceClient, validPaystackWebhook, verifyPaystack } from "../_shared/quote-payments.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const rawBody = await req.text();
  if (!await validPaystackWebhook(req, rawBody)) {
    return new Response("Invalid webhook signature", { status: 401 });
  }

  let event: { event?: string; data?: { reference?: string } };
  try { event = JSON.parse(rawBody); } catch { return new Response("Invalid JSON", { status: 400 }); }
  if (!["charge.success", "transaction.success"].includes(String(event.event))) {
    return new Response("Event received", { status: 200 });
  }

  const reference = String(event.data?.reference ?? "");
  if (!/^VENUSQ-[A-Za-z0-9-]{20,80}$/.test(reference)) return new Response("Event received", { status: 200 });

  const admin = serviceClient();
  const { data: installment } = await admin.from("service_quote_installments")
    .select("id,amount_kes,status").eq("paystack_reference", reference).maybeSingle();
  if (!installment || installment.status === "paid") return new Response("Event received", { status: 200 });

  try {
    const verified = await verifyPaystack(reference, installment.amount_kes);
    if (!verified.success) return new Response("Payment not verified", { status: 202 });
    const { error } = await admin.from("service_quote_installments").update({
      status: "paid",
      paid_at: verified.paidAt ?? new Date().toISOString(),
    }).eq("id", installment.id).neq("status", "paid");
    if (error) {
      console.error("Could not persist verified Paystack payment", error);
      return new Response("Temporary processing failure", { status: 500 });
    }
    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error("Paystack webhook verification failed", error);
    return new Response("Temporary verification failure", { status: 500 });
  }
});

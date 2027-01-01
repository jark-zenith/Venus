// Receives Safaricom's result. Protected by a secret token in the URL, idempotent, and checks the amount.
import { createClient } from "jsr:@supabase/supabase-js@2";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { queryStkPush, timingSafeEqual } from "../_shared/mpesa.ts";

const ack = () => new Response(JSON.stringify({ ResultCode: 0, ResultDesc: "Accepted" }), { headers: { "Content-Type": "application/json" } });


async function cacheUsdKesRate(admin: SupabaseClient, paidAt: string) {
  try {
    const transactionDate = new Date(paidAt).toISOString().slice(0, 10);
    const response = await fetch(`https://api.frankfurter.dev/v2/rates?base=USD&quotes=KES&date=${transactionDate}`);
    if (!response.ok) throw new Error(`FX provider returned ${response.status}`);
    const payload = await response.json();
    const row = Array.isArray(payload) ? payload[0] : payload;
    const rate = Number(row?.rate);
    const fxDate = String(row?.date ?? transactionDate).slice(0, 10);
    if (!Number.isFinite(rate) || rate <= 0) throw new Error('FX provider returned an invalid USD/KES rate');
    const { error } = await admin.from('admin_finance_fx_rates').upsert({
      fx_date: fxDate, usd_kes_rate: rate, provider: 'frankfurter', fetched_at: new Date().toISOString(),
    }, { onConflict: 'fx_date' });
    if (error) throw error;
    return { rate, date: fxDate };
  } catch (error) {
    console.error('Could not cache transaction-date USD/KES rate', error);
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const expected = Deno.env.get("MPESA_CALLBACK_TOKEN") ?? "";
  if (!expected || !timingSafeEqual(token, expected)) return new Response("Forbidden", { status: 403 });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = await req.json(); } catch {
    await admin.from("mpesa_callbacks").insert({ checkout_request_id: null, payload: { parse_error: true } });
    return ack();
  }
  const cb = body?.Body?.stkCallback;
  await admin.from("mpesa_callbacks").insert({ checkout_request_id: cb?.CheckoutRequestID ?? null, payload: body });
  if (!cb?.CheckoutRequestID) return ack();

  // Reject callbacks whose CheckoutRequestID does not match a saved pending
  // Venus record, and confirm successful payments with Daraja STK Query
  // before any paid-state update. Keep this block self-contained so later
  // Host Meeting callback edits stay easy to merge.
  const checkoutRequestId = String(cb.CheckoutRequestID);
  const pendingLookups = await Promise.all([
    admin.from("payments").select("id,status").eq("checkout_request_id", checkoutRequestId).maybeSingle(),
    admin.from("service_quote_payment_attempts").select("id,status").eq("checkout_request_id", checkoutRequestId).maybeSingle(),
    admin.from("movie_shop_payment_attempts").select("id,status").eq("checkout_request_id", checkoutRequestId).maybeSingle(),
    admin.from("shop_payment_attempts").select("id,status").eq("checkout_request_id", checkoutRequestId).maybeSingle(),
    admin.from("host_meeting_payment_intents").select("id,status").eq("checkout_request_id", checkoutRequestId).maybeSingle(),
  ]);
  if (pendingLookups.some((result) => result.error)) {
    console.error("Could not match M-Pesa CheckoutRequestID to a saved payment");
    return new Response("Temporary processing failure", { status: 500 });
  }
  const matchedPayment = pendingLookups.some((result) => result.data);
  if (!matchedPayment) return ack();
  if (cb.ResultCode === 0) {
    try {
      const queried = await queryStkPush(checkoutRequestId);
      if (!queried.confirmed) {
        console.error("Daraja STK Query did not confirm callback", queried.resultCode, queried.resultDesc);
        return new Response("Payment not confirmed", { status: 500 });
      }
    } catch (error) {
      console.error("Daraja STK Query failed", error instanceof Error ? error.message : "unknown");
      return new Response("Payment verification unavailable", { status: 500 });
    }
    await cacheUsdKesRate(admin, new Date().toISOString());
  }

  const { data: pay } = await admin.from("payments").select("id,contract_id,amount_kes,status")
    .eq("checkout_request_id", cb.CheckoutRequestID).maybeSingle();
  if (!pay) {
    const { data: quoteAttempt } = await admin.from("service_quote_payment_attempts")
      .select("id,installment_id,amount_kes,status,provider,reference")
      .eq("checkout_request_id", cb.CheckoutRequestID).maybeSingle();
    if (quoteAttempt?.provider === "mpesa") {
      if (quoteAttempt.status !== "pending") return ack();
      if (cb.ResultCode === 0) {
        const items = (cb.CallbackMetadata?.Item ?? []) as Array<{ Name?: string; Value?: unknown }>;
        const val = (n: string) => items.find((i) => i.Name === n)?.Value;
        const amount = Number(val("Amount"));
        const receipt = String(val("MpesaReceiptNumber") ?? "");
        if (amount !== Number(quoteAttempt.amount_kes) || !receipt) {
          const reason = "M-Pesa amount or receipt mismatch; manual review required";
          await admin.from("service_quote_payment_attempts").update({ status: "review_required", gateway_response: reason }).eq("id", quoteAttempt.id).eq("status", "pending");
          await admin.from("service_quote_installments").update({ status: "review_required" }).eq("id", quoteAttempt.installment_id).neq("status", "paid");
          await admin.from("audit_log").insert({ action: "MPESA_MISMATCH", entity: "service_quote_payment_attempts", entity_id: quoteAttempt.id, meta: { expected: quoteAttempt.amount_kes, received: amount } });
          return ack();
        }
        const paidAt = new Date().toISOString();
        const { error: installmentUpdateError } = await admin.from("service_quote_installments").update({
          status: "paid", paid_at: paidAt,
        }).eq("id", quoteAttempt.installment_id).in("status", ["pending", "paid"]).eq("paystack_reference", quoteAttempt.reference);
        if (installmentUpdateError) { console.error("Could not update M-Pesa quote installment", installmentUpdateError); return ack(); }
        const { error: attemptUpdateError } = await admin.from("service_quote_payment_attempts").update({
          status: "paid", receipt_number: receipt, channel: "mpesa", paid_at: paidAt,
          gateway_response: String(cb.ResultDesc ?? "M-Pesa payment confirmed").slice(0, 180),
        }).eq("id", quoteAttempt.id).eq("status", "pending");
        if (attemptUpdateError) { console.error("Could not update M-Pesa quote attempt", attemptUpdateError); return ack(); }
        await admin.from("audit_log").insert({ action: "PAYMENT_SUCCEEDED", entity: "service_quote_payment_attempts", entity_id: quoteAttempt.id, meta: { provider: "mpesa", receipt } });
      } else {
        const status = "failed";
        await admin.from("service_quote_payment_attempts").update({ status, gateway_response: String(cb.ResultDesc ?? "M-Pesa payment failed").slice(0, 180) }).eq("id", quoteAttempt.id).eq("status", "pending");
        await admin.from("service_quote_installments").update({ status: "failed" }).eq("id", quoteAttempt.installment_id).eq("status", "pending").eq("paystack_reference", quoteAttempt.reference);
      }
      return ack();
    }
    const { data: movieAttempt } = await admin.from("movie_shop_payment_attempts")
      .select("id,order_id,amount_kes,status,provider,reference").eq("checkout_request_id", cb.CheckoutRequestID).maybeSingle();
    if (movieAttempt?.provider === "mpesa") {
      if (movieAttempt.status !== "pending") return ack();
      const { data: movieOrder } = await admin.from("movie_shop_orders")
        .select("id,status,test_mode,amount_kes").eq("id", movieAttempt.order_id).maybeSingle();
      if (!movieOrder || movieOrder.test_mode || movieOrder.status !== "pending") return ack();
      if (cb.ResultCode === 0) {
        const items = (cb.CallbackMetadata?.Item ?? []) as Array<{ Name?: string; Value?: unknown }>;
        const val = (n: string) => items.find((i) => i.Name === n)?.Value;
        const amount = Number(val("Amount"));
        const receipt = String(val("MpesaReceiptNumber") ?? "");
        if (amount !== Number(movieAttempt.amount_kes) || amount !== Number(movieOrder.amount_kes) || !receipt) {
          const reason = "M-Pesa amount or receipt mismatch; manual review required";
          await admin.from("movie_shop_payment_attempts").update({ status: "review_required", gateway_response: reason }).eq("id", movieAttempt.id).eq("status", "pending");
          await admin.from("movie_shop_orders").update({ status: "review_required" }).eq("id", movieOrder.id).eq("status", "pending");
          await admin.from("audit_log").insert({ action: "MPESA_MISMATCH", entity: "movie_shop_payment_attempts", entity_id: movieAttempt.id, meta: { expected: movieAttempt.amount_kes, received: amount } });
          return ack();
        }
        const paidAt = new Date().toISOString();
        const { error: attemptUpdateError } = await admin.from("movie_shop_payment_attempts").update({
          status: "paid", receipt_number: receipt, channel: "mpesa", paid_at: paidAt,
          gateway_response: String(cb.ResultDesc ?? "M-Pesa payment confirmed").slice(0, 180),
        }).eq("id", movieAttempt.id).eq("status", "pending");
        if (attemptUpdateError) { console.error("Could not update Movie Shop M-Pesa attempt", attemptUpdateError); return ack(); }
        const { error: orderUpdateError } = await admin.from("movie_shop_orders").update({
          status: "paid", paid_at: paidAt, fulfillment_status: "awaiting_delivery",
        }).eq("id", movieOrder.id).eq("status", "pending").eq("test_mode", false);
        if (orderUpdateError) { console.error("Could not mark Movie Shop order paid", orderUpdateError); return ack(); }
        await admin.from("audit_log").insert({ action: "PAYMENT_SUCCEEDED", entity: "movie_shop_payment_attempts", entity_id: movieAttempt.id, meta: { provider: "mpesa", receipt } });
      } else {
        const reason = String(cb.ResultDesc ?? "M-Pesa payment failed").slice(0, 180);
        await admin.from("movie_shop_payment_attempts").update({ status: "failed", gateway_response: reason }).eq("id", movieAttempt.id).eq("status", "pending");
        await admin.from("movie_shop_orders").update({ status: "failed" }).eq("id", movieOrder.id).eq("status", "pending");
      }
      return ack();
    }

    const { data: shopAttempt } = await admin.from("shop_payment_attempts")
      .select("id,order_id,amount_kes,status,provider,reference").eq("checkout_request_id", cb.CheckoutRequestID).maybeSingle();
    if (shopAttempt?.provider === "mpesa") {
      if (shopAttempt.status !== "pending") return ack();
      const { data: shopOrder } = await admin.from("shop_orders")
        .select("id,status,amount_kes").eq("id", shopAttempt.order_id).maybeSingle();
      if (!shopOrder || shopOrder.status !== "pending") return ack();
      if (cb.ResultCode === 0) {
        const items = (cb.CallbackMetadata?.Item ?? []) as Array<{ Name?: string; Value?: unknown }>;
        const val = (n: string) => items.find((i) => i.Name === n)?.Value;
        const amount = Number(val("Amount"));
        const receipt = String(val("MpesaReceiptNumber") ?? "");
        if (amount !== Number(shopAttempt.amount_kes) || amount !== Number(shopOrder.amount_kes) || !receipt) {
          const reason = "M-Pesa amount or receipt mismatch; manual review required";
          await admin.from("shop_payment_attempts").update({ status: "review_required", gateway_response: reason }).eq("id", shopAttempt.id).eq("status", "pending");
          await admin.from("shop_orders").update({ status: "review_required" }).eq("id", shopOrder.id).eq("status", "pending");
          await admin.from("audit_log").insert({ action: "MPESA_MISMATCH", entity: "shop_payment_attempts", entity_id: shopAttempt.id, meta: { expected: shopAttempt.amount_kes, received: amount } });
          return ack();
        }
        const paidAt = new Date().toISOString();
        const { error: attemptUpdateError } = await admin.from("shop_payment_attempts").update({
          status: "paid", receipt_number: receipt, paid_at: paidAt,
          gateway_response: String(cb.ResultDesc ?? "M-Pesa payment confirmed").slice(0, 180),
        }).eq("id", shopAttempt.id).eq("status", "pending");
        if (attemptUpdateError) { console.error("Could not update Electronics Shop M-Pesa attempt", attemptUpdateError); return ack(); }
        const { error: orderUpdateError } = await admin.from("shop_orders").update({
          status: "paid", paid_at: paidAt, fulfillment_status: "pending_stock_confirmation", updated_at: paidAt,
        }).eq("id", shopOrder.id).eq("status", "pending");
        if (orderUpdateError) { console.error("Could not mark Electronics Shop order paid", orderUpdateError); return ack(); }
        await admin.from("audit_log").insert({ action: "PAYMENT_SUCCEEDED", entity: "shop_payment_attempts", entity_id: shopAttempt.id, meta: { provider: "mpesa", receipt } });
      } else {
        const reason = String(cb.ResultDesc ?? "M-Pesa payment failed").slice(0, 180);
        await admin.from("shop_payment_attempts").update({ status: "failed", gateway_response: reason }).eq("id", shopAttempt.id).eq("status", "pending");
        await admin.from("shop_orders").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", shopOrder.id).eq("status", "pending");
      }
      return ack();
    }

    const items = (cb.CallbackMetadata?.Item ?? []) as Array<{ Name?: string; Value?: unknown }>;
    const val = (n: string) => items.find((i) => i.Name === n)?.Value;
    const amount = cb.ResultCode === 0 ? Number(val("Amount")) : null;
    const receipt = cb.ResultCode === 0 ? String(val("MpesaReceiptNumber") ?? "") : null;
    const { error: reconcileError } = await admin.rpc("reconcile_host_meeting_mpesa_callback", {
      p_checkout_request_id: cb.CheckoutRequestID,
      p_result_code: cb.ResultCode,
      p_amount: Number.isFinite(amount as number) ? amount : null,
      p_receipt: receipt,
      p_result_desc: String(cb.ResultDesc ?? ""),
    });
    if (reconcileError) console.error("Could not reconcile meeting M-Pesa payment", reconcileError);
    return ack();
  }
  if (pay.status === "succeeded") return ack(); // already processed
  if (!["initiated", "pending"].includes(pay.status)) return ack();

  if (cb.ResultCode === 0) {
    // deno-lint-ignore no-explicit-any
    const items: any[] = cb.CallbackMetadata?.Item ?? [];
    const val = (n: string) => items.find((i) => i.Name === n)?.Value;
    const amount = Number(val("Amount"));
    const receipt = String(val("MpesaReceiptNumber") ?? "");
    if (amount !== pay.amount_kes || !receipt) {
      await admin.from("payments").update({ status: "failed", result_code: 0, result_desc: "amount or receipt mismatch: manual review" }).eq("id", pay.id);
      await admin.from("audit_log").insert({ action: "MPESA_MISMATCH", entity: "payments", entity_id: pay.id, meta: { expected: pay.amount_kes, received: amount } });
      return ack();
    }
    await admin.from("payments").update({ status: "succeeded", mpesa_receipt: receipt, result_code: 0, result_desc: String(cb.ResultDesc).slice(0, 200) }).eq("id", pay.id).in("status", ["initiated", "pending"]);
    await admin.from("contracts").update({ status: "active" }).eq("id", pay.contract_id).eq("status", "pending");
    await admin.from("audit_log").insert({ action: "PAYMENT_SUCCEEDED", entity: "payments", entity_id: pay.id, meta: { receipt } });
  } else {
    const status = cb.ResultCode === 1032 ? "cancelled" : cb.ResultCode === 1037 ? "timeout" : "failed";
    await admin.from("payments").update({ status, result_code: cb.ResultCode, result_desc: String(cb.ResultDesc).slice(0, 200) }).eq("id", pay.id);
  }
  return ack();
});

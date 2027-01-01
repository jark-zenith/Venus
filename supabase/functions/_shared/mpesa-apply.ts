import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export type StkCallback = {
  CheckoutRequestID?: string;
  ResultCode?: number;
  ResultDesc?: string;
  CallbackMetadata?: { Item?: Array<{ Name?: string; Value?: unknown }> };
};

const OPEN_ATTEMPT = ["pending", "awaiting_confirmation"];
const OPEN_CONTRACT = ["initiated", "pending", "awaiting_confirmation"];

function callbackItems(cb: StkCallback) {
  return (cb.CallbackMetadata?.Item ?? []) as Array<{ Name?: string; Value?: unknown }>;
}

function itemValue(cb: StkCallback, name: string) {
  return callbackItems(cb).find((item) => item.Name === name)?.Value;
}

export async function markMpesaAwaitingConfirmation(admin: SupabaseClient, checkoutRequestId: string) {
  const note = "Awaiting Daraja STK Query confirmation";
  await admin.from("payments").update({ status: "awaiting_confirmation", result_desc: note })
    .eq("checkout_request_id", checkoutRequestId).in("status", ["initiated", "pending"]);
  await admin.from("service_quote_payment_attempts").update({ status: "awaiting_confirmation", gateway_response: note })
    .eq("checkout_request_id", checkoutRequestId).eq("status", "pending");
  await admin.from("movie_shop_payment_attempts").update({ status: "awaiting_confirmation", gateway_response: note })
    .eq("checkout_request_id", checkoutRequestId).eq("status", "pending");
  await admin.from("shop_payment_attempts").update({ status: "awaiting_confirmation", gateway_response: note })
    .eq("checkout_request_id", checkoutRequestId).eq("status", "pending");
  await admin.from("host_meeting_payment_intents").update({ status: "awaiting_confirmation", gateway_response: note })
    .eq("checkout_request_id", checkoutRequestId).eq("status", "pending");
}

export async function applyMpesaCallback(admin: SupabaseClient, cb: StkCallback) {
  if (!cb.CheckoutRequestID) return;

  const { data: pay } = await admin.from("payments").select("id,contract_id,amount_kes,status")
    .eq("checkout_request_id", cb.CheckoutRequestID).maybeSingle();
  if (!pay) {
    const { data: quoteAttempt } = await admin.from("service_quote_payment_attempts")
      .select("id,installment_id,amount_kes,status,provider,reference")
      .eq("checkout_request_id", cb.CheckoutRequestID).maybeSingle();
    if (quoteAttempt?.provider === "mpesa") {
      if (!OPEN_ATTEMPT.includes(quoteAttempt.status)) return;
      if (cb.ResultCode === 0) {
        const amount = Number(itemValue(cb, "Amount"));
        const receipt = String(itemValue(cb, "MpesaReceiptNumber") ?? "");
        if (amount !== Number(quoteAttempt.amount_kes) || !receipt) {
          const reason = "M-Pesa amount or receipt mismatch; manual review required";
          await admin.from("service_quote_payment_attempts").update({ status: "review_required", gateway_response: reason }).eq("id", quoteAttempt.id).in("status", OPEN_ATTEMPT);
          await admin.from("service_quote_installments").update({ status: "review_required" }).eq("id", quoteAttempt.installment_id).neq("status", "paid");
          await admin.from("audit_log").insert({ action: "MPESA_MISMATCH", entity: "service_quote_payment_attempts", entity_id: quoteAttempt.id, meta: { expected: quoteAttempt.amount_kes, received: amount } });
          return;
        }
        const paidAt = new Date().toISOString();
        const { error: installmentUpdateError } = await admin.from("service_quote_installments").update({
          status: "paid", paid_at: paidAt,
        }).eq("id", quoteAttempt.installment_id).in("status", ["pending", "paid"]).eq("paystack_reference", quoteAttempt.reference);
        if (installmentUpdateError) { console.error("Could not update M-Pesa quote installment", installmentUpdateError); return; }
        const { error: attemptUpdateError } = await admin.from("service_quote_payment_attempts").update({
          status: "paid", receipt_number: receipt, channel: "mpesa", paid_at: paidAt,
          gateway_response: String(cb.ResultDesc ?? "M-Pesa payment confirmed").slice(0, 180),
        }).eq("id", quoteAttempt.id).in("status", OPEN_ATTEMPT);
        if (attemptUpdateError) { console.error("Could not update M-Pesa quote attempt", attemptUpdateError); return; }
        await admin.from("audit_log").insert({ action: "PAYMENT_SUCCEEDED", entity: "service_quote_payment_attempts", entity_id: quoteAttempt.id, meta: { provider: "mpesa", receipt } });
      } else {
        await admin.from("service_quote_payment_attempts").update({ status: "failed", gateway_response: String(cb.ResultDesc ?? "M-Pesa payment failed").slice(0, 180) }).eq("id", quoteAttempt.id).in("status", OPEN_ATTEMPT);
        await admin.from("service_quote_installments").update({ status: "failed" }).eq("id", quoteAttempt.installment_id).eq("status", "pending").eq("paystack_reference", quoteAttempt.reference);
      }
      return;
    }

    const { data: movieAttempt } = await admin.from("movie_shop_payment_attempts")
      .select("id,order_id,amount_kes,status,provider,reference").eq("checkout_request_id", cb.CheckoutRequestID).maybeSingle();
    if (movieAttempt?.provider === "mpesa") {
      if (!OPEN_ATTEMPT.includes(movieAttempt.status)) return;
      const { data: movieOrder } = await admin.from("movie_shop_orders")
        .select("id,status,test_mode,amount_kes").eq("id", movieAttempt.order_id).maybeSingle();
      if (!movieOrder || movieOrder.test_mode || movieOrder.status !== "pending") return;
      if (cb.ResultCode === 0) {
        const amount = Number(itemValue(cb, "Amount"));
        const receipt = String(itemValue(cb, "MpesaReceiptNumber") ?? "");
        if (amount !== Number(movieAttempt.amount_kes) || amount !== Number(movieOrder.amount_kes) || !receipt) {
          const reason = "M-Pesa amount or receipt mismatch; manual review required";
          await admin.from("movie_shop_payment_attempts").update({ status: "review_required", gateway_response: reason }).eq("id", movieAttempt.id).in("status", OPEN_ATTEMPT);
          await admin.from("movie_shop_orders").update({ status: "review_required" }).eq("id", movieOrder.id).eq("status", "pending");
          await admin.from("audit_log").insert({ action: "MPESA_MISMATCH", entity: "movie_shop_payment_attempts", entity_id: movieAttempt.id, meta: { expected: movieAttempt.amount_kes, received: amount } });
          return;
        }
        const paidAt = new Date().toISOString();
        const { error: attemptUpdateError } = await admin.from("movie_shop_payment_attempts").update({
          status: "paid", receipt_number: receipt, channel: "mpesa", paid_at: paidAt,
          gateway_response: String(cb.ResultDesc ?? "M-Pesa payment confirmed").slice(0, 180),
        }).eq("id", movieAttempt.id).in("status", OPEN_ATTEMPT);
        if (attemptUpdateError) { console.error("Could not update Movie Shop M-Pesa attempt", attemptUpdateError); return; }
        const { error: orderUpdateError } = await admin.from("movie_shop_orders").update({
          status: "paid", paid_at: paidAt, fulfillment_status: "awaiting_delivery",
        }).eq("id", movieOrder.id).eq("status", "pending").eq("test_mode", false);
        if (orderUpdateError) { console.error("Could not mark Movie Shop order paid", orderUpdateError); return; }
        await admin.from("audit_log").insert({ action: "PAYMENT_SUCCEEDED", entity: "movie_shop_payment_attempts", entity_id: movieAttempt.id, meta: { provider: "mpesa", receipt } });
      } else {
        const reason = String(cb.ResultDesc ?? "M-Pesa payment failed").slice(0, 180);
        await admin.from("movie_shop_payment_attempts").update({ status: "failed", gateway_response: reason }).eq("id", movieAttempt.id).in("status", OPEN_ATTEMPT);
        await admin.from("movie_shop_orders").update({ status: "failed" }).eq("id", movieOrder.id).eq("status", "pending");
      }
      return;
    }

    const { data: shopAttempt } = await admin.from("shop_payment_attempts")
      .select("id,order_id,amount_kes,status,provider,reference").eq("checkout_request_id", cb.CheckoutRequestID).maybeSingle();
    if (shopAttempt?.provider === "mpesa") {
      if (!OPEN_ATTEMPT.includes(shopAttempt.status)) return;
      const { data: shopOrder } = await admin.from("shop_orders")
        .select("id,status,amount_kes").eq("id", shopAttempt.order_id).maybeSingle();
      if (!shopOrder || shopOrder.status !== "pending") return;
      if (cb.ResultCode === 0) {
        const amount = Number(itemValue(cb, "Amount"));
        const receipt = String(itemValue(cb, "MpesaReceiptNumber") ?? "");
        if (amount !== Number(shopAttempt.amount_kes) || amount !== Number(shopOrder.amount_kes) || !receipt) {
          const reason = "M-Pesa amount or receipt mismatch; manual review required";
          await admin.from("shop_payment_attempts").update({ status: "review_required", gateway_response: reason }).eq("id", shopAttempt.id).in("status", OPEN_ATTEMPT);
          await admin.from("shop_orders").update({ status: "review_required" }).eq("id", shopOrder.id).eq("status", "pending");
          await admin.from("audit_log").insert({ action: "MPESA_MISMATCH", entity: "shop_payment_attempts", entity_id: shopAttempt.id, meta: { expected: shopAttempt.amount_kes, received: amount } });
          return;
        }
        const paidAt = new Date().toISOString();
        const { error: attemptUpdateError } = await admin.from("shop_payment_attempts").update({
          status: "paid", receipt_number: receipt, paid_at: paidAt,
          gateway_response: String(cb.ResultDesc ?? "M-Pesa payment confirmed").slice(0, 180),
        }).eq("id", shopAttempt.id).in("status", OPEN_ATTEMPT);
        if (attemptUpdateError) { console.error("Could not update Electronics Shop M-Pesa attempt", attemptUpdateError); return; }
        const { error: orderUpdateError } = await admin.from("shop_orders").update({
          status: "paid", paid_at: paidAt, fulfillment_status: "pending_stock_confirmation", updated_at: paidAt,
        }).eq("id", shopOrder.id).eq("status", "pending");
        if (orderUpdateError) { console.error("Could not mark Electronics Shop order paid", orderUpdateError); return; }
        await admin.from("audit_log").insert({ action: "PAYMENT_SUCCEEDED", entity: "shop_payment_attempts", entity_id: shopAttempt.id, meta: { provider: "mpesa", receipt } });
      } else {
        const reason = String(cb.ResultDesc ?? "M-Pesa payment failed").slice(0, 180);
        await admin.from("shop_payment_attempts").update({ status: "failed", gateway_response: reason }).eq("id", shopAttempt.id).in("status", OPEN_ATTEMPT);
        await admin.from("shop_orders").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", shopOrder.id).eq("status", "pending");
      }
      return;
    }

    const amount = cb.ResultCode === 0 ? Number(itemValue(cb, "Amount")) : null;
    const receipt = cb.ResultCode === 0 ? String(itemValue(cb, "MpesaReceiptNumber") ?? "") : null;
    const { error: reconcileError } = await admin.rpc("reconcile_host_meeting_mpesa_callback", {
      p_checkout_request_id: cb.CheckoutRequestID,
      p_result_code: cb.ResultCode,
      p_amount: Number.isFinite(amount as number) ? amount : null,
      p_receipt: receipt,
      p_result_desc: String(cb.ResultDesc ?? ""),
    });
    if (reconcileError) console.error("Could not reconcile meeting M-Pesa payment", reconcileError);
    return;
  }

  if (pay.status === "succeeded") return;
  if (!OPEN_CONTRACT.includes(pay.status)) return;

  if (cb.ResultCode === 0) {
    const amount = Number(itemValue(cb, "Amount"));
    const receipt = String(itemValue(cb, "MpesaReceiptNumber") ?? "");
    if (amount !== pay.amount_kes || !receipt) {
      await admin.from("payments").update({ status: "failed", result_code: 0, result_desc: "amount or receipt mismatch: manual review" }).eq("id", pay.id);
      await admin.from("audit_log").insert({ action: "MPESA_MISMATCH", entity: "payments", entity_id: pay.id, meta: { expected: pay.amount_kes, received: amount } });
      return;
    }
    await admin.from("payments").update({ status: "succeeded", mpesa_receipt: receipt, result_code: 0, result_desc: String(cb.ResultDesc).slice(0, 200) }).eq("id", pay.id).in("status", OPEN_CONTRACT);
    await admin.from("contracts").update({ status: "active" }).eq("id", pay.contract_id).eq("status", "pending");
    await admin.from("audit_log").insert({ action: "PAYMENT_SUCCEEDED", entity: "payments", entity_id: pay.id, meta: { receipt } });
  } else {
    const status = cb.ResultCode === 1032 ? "cancelled" : cb.ResultCode === 1037 ? "timeout" : "failed";
    await admin.from("payments").update({ status, result_code: cb.ResultCode, result_desc: String(cb.ResultDesc).slice(0, 200) }).eq("id", pay.id).in("status", OPEN_CONTRACT);
  }
}

export function nextReconcileDelayMs(attemptCount: number) {
  const minutes = Math.min(30, 2 ** Math.max(0, attemptCount));
  return minutes * 60 * 1000;
}

export const MPESA_CONFIRMATION_MAX_AGE_MS = 24 * 60 * 60 * 1000;

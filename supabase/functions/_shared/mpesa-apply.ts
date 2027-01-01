import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export type StkCallback = {
  CheckoutRequestID?: string;
  ResultCode?: number;
  ResultDesc?: string;
  CallbackMetadata?: { Item?: Array<{ Name?: string; Value?: unknown }> };
};

export const MPESA_AWAITING_CONFIRMATION_MESSAGE =
  "We've received your M-Pesa payment and are confirming it. No need to pay again.";

function callbackItems(cb: StkCallback) {
  return (cb.CallbackMetadata?.Item ?? []) as Array<{ Name?: string; Value?: unknown }>;
}

function itemValue(cb: StkCallback, name: string) {
  return callbackItems(cb).find((item) => item.Name === name)?.Value;
}

export async function markMpesaAwaitingConfirmation(admin: SupabaseClient, checkoutRequestId: string) {
  const note = "Awaiting Daraja STK Query confirmation";
  const updates = await Promise.all([
    admin.from("payments").update({ status: "awaiting_confirmation", result_desc: note })
      .eq("checkout_request_id", checkoutRequestId).in("status", ["initiated", "pending"]),
    admin.from("service_quote_payment_attempts").update({ status: "awaiting_confirmation", gateway_response: note })
      .eq("checkout_request_id", checkoutRequestId).eq("status", "pending"),
    admin.from("movie_shop_payment_attempts").update({ status: "awaiting_confirmation", gateway_response: note })
      .eq("checkout_request_id", checkoutRequestId).eq("status", "pending"),
    admin.from("shop_payment_attempts").update({ status: "awaiting_confirmation", gateway_response: note })
      .eq("checkout_request_id", checkoutRequestId).eq("status", "pending"),
    admin.from("host_meeting_payment_intents").update({ status: "awaiting_confirmation", gateway_response: note })
      .eq("checkout_request_id", checkoutRequestId).eq("status", "pending"),
  ]);
  const failed = updates.find((result) => result.error);
  if (failed?.error) throw new Error(failed.error.message);
}

export async function applyMpesaCallback(admin: SupabaseClient, cb: StkCallback) {
  if (!cb.CheckoutRequestID) throw new Error("CheckoutRequestID is required");
  const amount = cb.ResultCode === 0 ? Number(itemValue(cb, "Amount")) : null;
  const receipt = cb.ResultCode === 0 ? String(itemValue(cb, "MpesaReceiptNumber") ?? "") : null;
  const { data, error } = await admin.rpc("apply_mpesa_stk_callback", {
    p_checkout_request_id: cb.CheckoutRequestID,
    p_result_code: cb.ResultCode ?? null,
    p_amount: Number.isFinite(amount as number) ? amount : null,
    p_receipt: receipt,
    p_result_desc: String(cb.ResultDesc ?? ""),
  });
  if (error) throw new Error(error.message);
  if (!data || (data as { ok?: unknown }).ok !== true) {
    throw new Error("M-Pesa payment application did not complete");
  }
  return data;
}

export async function expireMpesaConfirmation(admin: SupabaseClient, checkoutRequestId: string) {
  const { data, error } = await admin.rpc("expire_mpesa_confirmation", {
    p_checkout_request_id: checkoutRequestId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export function nextReconcileDelayMs(attemptCount: number) {
  const minutes = Math.min(30, 2 ** Math.max(0, attemptCount));
  return minutes * 60 * 1000;
}

export const MPESA_CONFIRMATION_MAX_AGE_MS = 24 * 60 * 60 * 1000;

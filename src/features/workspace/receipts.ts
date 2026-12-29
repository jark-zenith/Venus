import type { PaymentRecord } from "@/lib/api";

/** A receipt exists only for a live payment that server-side verification marked paid. */
export function isReceiptEligible(payment: PaymentRecord): boolean {
  return payment.status === "paid" && !payment.test_mode && Boolean(payment.paid_at) && Boolean(payment.reference);
}

export const REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{4,120}$/;

export function receiptPath(reference: string, source?: PaymentRecord["source"]): string {
  const query = new URLSearchParams({ ref: reference });
  if (source) query.set("source", source);
  return `/workspace/receipt?${query.toString()}`;
}

export const CHANNEL_LABELS: Record<string, string> = {
  card: "Card",
  mobile_money: "Mobile money",
  mpesa: "M-Pesa",
  bank: "Bank",
  bank_transfer: "Bank transfer",
  ussd: "USSD",
  qr: "QR",
  apple_pay: "Apple Pay",
  eft: "EFT",
};

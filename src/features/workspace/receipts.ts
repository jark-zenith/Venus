import type { PaymentRecord } from "@/lib/api";

/** A receipt exists only for a live payment that server-side verification marked paid. */
export function isReceiptEligible(payment: PaymentRecord): boolean {
  return payment.status === "paid" && !payment.test_mode && Boolean(payment.paid_at) && Boolean(payment.reference);
}

export const REFERENCE_PATTERN = /^VENUS[QM]-[A-Za-z0-9-]{8,80}$/;

export function receiptPath(reference: string): string {
  return `/workspace/receipt?ref=${encodeURIComponent(reference)}`;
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

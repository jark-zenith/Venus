// Safaricom Daraja helpers. Secrets come from `supabase secrets set` and never reach the browser.
export const BASE = Deno.env.get("MPESA_ENV") === "production"
  ? "https://api.safaricom.co.ke"
  : "https://sandbox.safaricom.co.ke";

/** Daraja timestamp, yyyyMMddHHmmss in East Africa Time. */
export function timestamp(d = new Date()): string {
  return new Date(d.getTime() + 3 * 3600 * 1000).toISOString().replace(/[-:T]/g, "").slice(0, 14);
}

export const password = (shortcode: string, passkey: string, ts: string) => btoa(`${shortcode}${passkey}${ts}`);

/** Accepts 07xx/01xx or 2547xx/2541xx and returns 2547xxxxxxxx, or null. */
export function normalizeMsisdn(input: string): string | null {
  const d = input.replace(/[\s+()-]/g, "");
  if (/^0[17]\d{8}$/.test(d)) return "254" + d.slice(1);
  if (/^254[17]\d{8}$/.test(d)) return d;
  return null;
}

export async function accessToken(): Promise<string> {
  const key = Deno.env.get("MPESA_CONSUMER_KEY")!;
  const secret = Deno.env.get("MPESA_CONSUMER_SECRET")!;
  const r = await fetch(`${BASE}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: "Basic " + btoa(`${key}:${secret}`) },
  });
  if (!r.ok) throw new Error("Daraja authentication failed");
  return (await r.json()).access_token;
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}


export const BUY_GOODS_TRANSACTION_TYPE = "CustomerBuyGoodsOnline";

export class MpesaError extends Error {
  status: number;
  issues: string[];
  constructor(message: string, status = 502, issues: string[] = []) {
    super(message);
    this.name = "MpesaError";
    this.status = status;
    this.issues = issues;
  }
}

/** Human-readable readiness checks; never returns secret values. */
export function mpesaConfigurationIssues(): string[] {
  const shortcode = Deno.env.get("MPESA_SHORTCODE") ?? "";
  const partyB = Deno.env.get("MPESA_PARTYB") ?? "";
  const callbackUrl = Deno.env.get("MPESA_CALLBACK_URL") ?? "";
  let callbackIsHttps = false;
  try { callbackIsHttps = new URL(callbackUrl).protocol === "https:"; } catch { /* reported below */ }
  const checks: Array<[string, boolean]> = [
    ["MPESA_ENV must be production", Deno.env.get("MPESA_ENV") === "production"],
    ["MPESA_TRANSACTION_TYPE must be CustomerBuyGoodsOnline", Deno.env.get("MPESA_TRANSACTION_TYPE") === BUY_GOODS_TRANSACTION_TYPE],
    ["MPESA_CONSUMER_KEY is missing", Boolean(Deno.env.get("MPESA_CONSUMER_KEY"))],
    ["MPESA_CONSUMER_SECRET is missing", Boolean(Deno.env.get("MPESA_CONSUMER_SECRET"))],
    ["MPESA_SHORTCODE is missing", Boolean(shortcode)],
    ["MPESA_PARTYB (approved Buy Goods Till number) is missing", Boolean(partyB)],
    ["MPESA_PASSKEY is missing", Boolean(Deno.env.get("MPESA_PASSKEY"))],
    ["MPESA_CALLBACK_URL must be a valid HTTPS URL", callbackIsHttps],
    ["MPESA_CALLBACK_TOKEN is missing", Boolean(Deno.env.get("MPESA_CALLBACK_TOKEN"))],
  ];
  return checks.filter(([, passed]) => !passed).map(([issue]) => issue);
}

export interface BuyGoodsStkInput {
  amountKes: number;
  phone: string;
  accountReference: string;
  transactionDesc: string;
}

export interface BuyGoodsStkResult {
  checkoutRequestId: string;
  merchantRequestId: string | null;
  phone: string;
  phoneLast4: string;
  customerMessage: string;
}

/** Starts one production Buy Goods STK request after validating all required secrets. */
export async function startBuyGoodsStkPush(input: BuyGoodsStkInput): Promise<BuyGoodsStkResult> {
  const issues = mpesaConfigurationIssues();
  if (issues.length) throw new MpesaError("M-Pesa production configuration is incomplete.", 503, issues);
  if (!Number.isSafeInteger(input.amountKes) || input.amountKes < 1 || input.amountKes > 250000) {
    throw new MpesaError("M-Pesa amount must be between KSh 1 and KSh 250,000.", 400);
  }
  const phone = normalizeMsisdn(input.phone);
  if (!phone) throw new MpesaError("Enter a valid Kenyan M-Pesa number, such as 0712345678.", 400);

  const shortcode = Deno.env.get("MPESA_SHORTCODE")!;
  const partyB = Deno.env.get("MPESA_PARTYB")!;
  const passkey = Deno.env.get("MPESA_PASSKEY")!;
  const callback = new URL(Deno.env.get("MPESA_CALLBACK_URL")!);
  callback.searchParams.set("token", Deno.env.get("MPESA_CALLBACK_TOKEN")!);
  const ts = timestamp();
  let response: Response;
  try {
    response = await fetch(`${BASE}/mpesa/stkpush/v1/processrequest`, {
      method: "POST",
      headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        BusinessShortCode: shortcode,
        Password: password(shortcode, passkey, ts),
        Timestamp: ts,
        TransactionType: BUY_GOODS_TRANSACTION_TYPE,
        Amount: input.amountKes,
        PartyA: phone,
        PartyB: partyB,
        PhoneNumber: phone,
        CallBackURL: callback.toString(),
        AccountReference: input.accountReference.replace(/[^A-Za-z0-9]/g, "").slice(0, 12) || "VENUS",
        TransactionDesc: input.transactionDesc.replace(/[^A-Za-z0-9 ]/g, "").slice(0, 13) || "VENUS ORDER",
      }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new MpesaError("Could not reach Safaricom Daraja. Please try again.", 502);
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.ResponseCode !== "0" || !payload.CheckoutRequestID) {
    throw new MpesaError(String(payload.errorMessage ?? payload.ResponseDescription ?? "Safaricom could not start the STK prompt.").slice(0, 220), 502);
  }
  return {
    checkoutRequestId: String(payload.CheckoutRequestID),
    merchantRequestId: payload.MerchantRequestID ? String(payload.MerchantRequestID) : null,
    phone,
    phoneLast4: phone.slice(-4),
    customerMessage: String(payload.CustomerMessage ?? "STK prompt sent. Enter your M-Pesa PIN on your phone."),
  };
}

export interface StkPushQueryResult {
  confirmed: boolean;
  resultCode: string | null;
  resultDesc: string | null;
}

/** Confirms an STK Push with Daraja before Venus marks the matching payment paid. */
export async function queryStkPush(checkoutRequestId: string): Promise<StkPushQueryResult> {
  const shortcode = Deno.env.get("MPESA_SHORTCODE") ?? "";
  const passkey = Deno.env.get("MPESA_PASSKEY") ?? "";
  if (!shortcode || !passkey || !checkoutRequestId) {
    throw new MpesaError("M-Pesa STK Query is not configured.", 503);
  }
  const ts = timestamp();
  let response: Response;
  try {
    response = await fetch(`${BASE}/mpesa/stkpushquery/v1/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        BusinessShortCode: shortcode,
        Password: password(shortcode, passkey, ts),
        Timestamp: ts,
        CheckoutRequestID: checkoutRequestId,
      }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new MpesaError("Could not confirm the M-Pesa payment with Safaricom.", 502);
  }
  const payload = await response.json().catch(() => ({}));
  const resultCode = payload.ResultCode == null ? null : String(payload.ResultCode);
  return {
    confirmed: response.ok && resultCode === "0",
    resultCode,
    resultDesc: payload.ResultDesc == null && payload.errorMessage == null
      ? null
      : String(payload.ResultDesc ?? payload.errorMessage),
  };
}

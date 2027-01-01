import { createClient } from "jsr:@supabase/supabase-js@2";

export const SITE_ORIGINS = [
  Deno.env.get("SITE_ORIGIN") ?? "",
  "https://venuswork.co.ke",
  "https://venus-work.onrender.com",
].filter(Boolean).map((origin) => origin.replace(/\/+$/, ""));

export function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get("Origin") ?? "";
  return {
    "Access-Control-Allow-Origin": SITE_ORIGINS.includes(origin) ? origin : "null",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export function serviceClient() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function userClient(req: Request) {
  const key = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
  return createClient(Deno.env.get("SUPABASE_URL")!, key, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function createToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function siteOrigin(): string {
  return (Deno.env.get("SITE_ORIGIN") || "https://venuswork.co.ke").replace(/\/+$/, "");
}

export function paystackTestSecret(): string | null {
  const configured = Deno.env.get("PAYSTACK_TEST_SECRET_KEY") ?? "";
  if (configured.startsWith("sk_test_")) return configured;
  const existing = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
  return existing.startsWith("sk_test_") ? existing : null;
}

export async function verifyPaystack(reference: string, expectedKes: number, secretOverride?: string) {
  const secret = secretOverride ?? Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!secret) throw new Error("PAYSTACK_SECRET_KEY is not configured.");
  const response = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), {
    headers: { Authorization: "Bearer " + secret },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.status || !payload.data) {
    throw new Error("Paystack could not verify this transaction.");
  }
  const transaction = payload.data;
  return {
    success: transaction.status === "success"
      && transaction.reference === reference
      && Number(transaction.amount) === expectedKes * 100
      && transaction.currency === "KES",
    status: String(transaction.status ?? ""),
    reference: String(transaction.reference ?? ""),
    amount: Number(transaction.amount ?? 0),
    currency: String(transaction.currency ?? ""),
    paidAt: transaction.paid_at ?? null,
    transactionId: transaction.id == null ? null : String(transaction.id),
    channel: transaction.channel ?? null,
    receiptNumber: transaction.receipt_number ?? null,
    gatewayResponse: transaction.gateway_response ?? null,
  };
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

async function hmacHex(secret: string, value: string | Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"],
  );
  const payload = typeof value === "string" ? new TextEncoder().encode(value) : value;
  const signature = await crypto.subtle.sign("HMAC", key, payload as BufferSource);
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function validPaystackWebhook(req: Request, rawBody: Uint8Array): Promise<boolean> {
  const signingSecret = Deno.env.get("PAYSTACK_WEBHOOK_SECRET") ?? "";
  const newHeader = req.headers.get("Paystack-Signature") ?? "";
  if (newHeader) {
    let timestamp: string | null = null;
    const signatures: string[] = [];
    for (const part of newHeader.split(",")) {
      const separator = part.indexOf("=");
      if (separator < 0) continue;
      const key = part.slice(0, separator).trim();
      const value = part.slice(separator + 1).trim();
      if (key === "t") {
        if (timestamp !== null || !/^[0-9]+$/.test(value)) return false;
        timestamp = value;
      } else if (key === "v1") {
        const colon = value.indexOf(":");
        if (colon < 0) continue;
        const keyId = value.slice(0, colon);
        const signature = value.slice(colon + 1);
        if (keyId.startsWith("whk_") && /^[0-9a-f]{128}$/.test(signature)) signatures.push(signature);
      }
    }
    const epoch = timestamp === null ? NaN : Number(timestamp);
    if (timestamp !== null && Number.isSafeInteger(epoch) && Math.abs(Date.now() / 1000 - epoch) <= 300 && signatures.length) {
      const prefix = new TextEncoder().encode(timestamp + ".");
      const message = new Uint8Array(prefix.length + rawBody.length);
      message.set(prefix, 0);
      message.set(rawBody, prefix.length);
      const candidateSecrets = [
        signingSecret,
        Deno.env.get("PAYSTACK_SECRET_KEY") ?? "",
        paystackTestSecret() ?? "",
      ].filter(Boolean);
      for (const secret of candidateSecrets) {
        const expected = await hmacHex(secret, message);
        if (signatures.some((signature) => constantTimeEqual(expected, signature))) return true;
      }
    }
  }

  // Paystack's documented webhook signature is HMAC SHA512 of the raw body,
  // sent as x-paystack-signature and keyed with the merchant secret key.
  const legacyHeader = req.headers.get("x-paystack-signature") ?? "";
  if (/^[0-9a-f]{128}$/.test(legacyHeader)) {
    const candidateSecrets = [
      signingSecret,
      Deno.env.get("PAYSTACK_SECRET_KEY") ?? "",
      paystackTestSecret() ?? "",
    ].filter(Boolean);
    for (const secret of candidateSecrets) {
      const expected = await hmacHex(secret, rawBody);
      if (constantTimeEqual(expected, legacyHeader)) return true;
    }
  }
  return false;
}

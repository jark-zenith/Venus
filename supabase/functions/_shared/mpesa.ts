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

import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PAYSTACK_SECRET = (() => {\n  const candidate = Deno.env.get("PAYSTACK_TEST_SECRET_KEY") ?? Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";\n  return candidate.startsWith("sk_test_") ? candidate : "";\n})();
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
async function validSignature(raw: Uint8Array, signature: string | null) {
  if (!signature) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(PAYSTACK_SECRET), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const payload = new ArrayBuffer(raw.byteLength);
  new Uint8Array(payload).set(raw);
  const expected = hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, payload)));
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!PAYSTACK_SECRET) return new Response("Paystack test mode is not configured", { status: 503 });
  const raw = new Uint8Array(await req.arrayBuffer());
  if (!await validSignature(raw, req.headers.get("x-paystack-signature"))) return new Response("Invalid signature", { status: 401 });
  let event: any;
  try { event = JSON.parse(new TextDecoder().decode(raw)); } catch { return new Response("Invalid JSON", { status: 400 }); }
  if (event.event !== "charge.success" && event.event !== "charge.failed") return new Response("Event received", { status: 200 });
  const reference = String(event.data?.reference ?? "");
  if (!/^VENUSHM-[A-Za-z0-9_-]{20,80}$/.test(reference)) return new Response("Event received", { status: 200 });
  const { data: intent, error } = await admin.from("host_meeting_payment_intents").select("*").eq("reference", reference).maybeSingle();
  if (error) return new Response("Temporary processing failure", { status: 500 });
  if (!intent) return new Response("Event received", { status: 200 });
  if (intent.status === "paid" || intent.status === "consumed") return new Response("Already reconciled", { status: 200 });
  if (event.event === "charge.failed") {
    const { error: updateError } = await admin.from("host_meeting_payment_intents").update({ status: "failed", gateway_response: String(event.data?.gateway_response ?? "Paystack reported a failed charge").slice(0, 180) }).eq("id", intent.id).in("status", ["pending", "failed"]);
    return updateError ? new Response("Temporary processing failure", { status: 500 }) : new Response("Failure recorded", { status: 200 });
  }
  const res = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), { headers: { authorization: "Bearer " + PAYSTACK_SECRET } });
  const verified = await res.json();
  if (!res.ok || !verified.status || verified.data?.status !== "success") return new Response("Payment not verified", { status: 500 });
  if (verified.data.reference !== reference || Number(verified.data.amount) !== Number(intent.amount_minor) || verified.data.currency !== intent.currency) {
    await admin.from("host_meeting_payment_intents").update({ status: "review_required", gateway_response: "Paystack amount, currency or reference mismatch." }).eq("id", intent.id);
    return new Response("Payment requires manual review", { status: 200 });
  }
  const { error: updateError } = await admin.from("host_meeting_payment_intents").update({
    status: "paid", gateway_transaction_id: String(verified.data.id), gateway_response: String(verified.data.gateway_response ?? "").slice(0, 180), verified_at: new Date().toISOString(),
  }).eq("id", intent.id).eq("status", "pending");
  return updateError ? new Response("Temporary processing failure", { status: 500 }) : new Response("Payment recorded", { status: 200 });
});

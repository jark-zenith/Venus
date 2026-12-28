import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { hasAal2 } from "../_shared/jwt-aal.js";
import { accessToken as mpesaAccessToken, BASE as MPESA_BASE, normalizeMsisdn, password as mpesaPassword, timestamp as mpesaTimestamp } from "../_shared/mpesa.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PAYSTACK_SECRET = (() => {
  const candidate = Deno.env.get("PAYSTACK_TEST_SECRET_KEY") ?? Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
  return candidate.startsWith("sk_test_") ? candidate : "";
})();
const APP_URL = (Deno.env.get("VENUS_PUBLIC_URL") ?? "https://venus-work.onrender.com").replace(/\/$/, "");
const USD_PER_HOUR = 5;
const MAX_PREPAID_HOURS = 8;
const MAX_PREPAID_MINUTES = MAX_PREPAID_HOURS * 60;
const MIN_PAYSTACK_AMOUNT_MINOR = 200;
const MIN_PAYSTACK_MINUTES = 24;
const MPESA_BUY_GOODS_TYPE = "CustomerBuyGoodsOnline";
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz";
const cors = {
  // Requests are authenticated with an explicit Supabase bearer token, not cookies.
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
type Json = Record<string, unknown>;
const response = (body: Json, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json", "cache-control": "no-store" } });
const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (value: string) => new Uint8Array((value.match(/.{2}/g) ?? []).map((x) => parseInt(x, 16)));
const bytea = (bytes: Uint8Array) => "\\x" + hex(bytes);
const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const generateCode = () => {
  const part = (n: number) => Array.from(randomBytes(n), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
  return part(3) + "-" + part(4) + "-" + part(3);
};
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

async function hashSecret(value: string) {
  const salt = randomBytes(16);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(value), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 310000 }, key, 256);
  return { salt: bytea(salt), hash: bytea(new Uint8Array(bits)) };
}
async function verifySecret(value: string, saltValue: string, hashValue: string) {
  const salt = fromHex(saltValue.replace(/^\\x/, ""));
  const expected = fromHex(hashValue.replace(/^\\x/, ""));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(value), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 310000 }, key, expected.length * 8));
  if (bits.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < bits.length; i++) diff |= bits[i] ^ expected[i];
  return diff === 0;
}
function publicMeeting(m: any) {
  return {
    id: m.id, code: m.code, title: m.title, roomId: m.room_id, atmosphere: m.atmosphere,
    appearance: m.appearance, branding: m.branding, capacity: m.capacity, lobby: m.lobby,
    entry: m.entry, inPerson: m.in_person, createdAt: new Date(m.created_at).getTime(),
    startedAt: m.started_at ? new Date(m.started_at).getTime() : null,
    endedAt: m.ended_at ? new Date(m.ended_at).getTime() : null,
    billing: { plan: m.billing_plan, hours: m.billing_hours,
      minutes: m.billing_hours == null ? null : Math.round(Number(m.billing_hours) * 60),
      amountUsd: Number(m.billing_amount_minor ?? 0) / 100,
      endsAt: m.ends_at ? new Date(m.ends_at).getTime() : null },
  };
}
function publicParticipant(p: any) {
  return { id: p.id, name: p.display_name, role: p.role, avatar: p.avatar, seat: p.seat ?? 0,
    mic: false, cam: false, screen: false, hand: false, connected: p.state === "admitted",
    state: p.state, joinedAt: new Date(p.joined_at).getTime(),
    streams: { mic: null, cam: null, screen: null } };
}
async function broadcast(meetingId: string, event: string, payload: Json) {
  const channel = admin.channel("meeting:" + meetingId + ":events", { config: { private: true } });
  try {
    const status = await new Promise<string>((resolve) => channel.subscribe((next) => {
      if (next === "SUBSCRIBED" || next === "CHANNEL_ERROR" || next === "TIMED_OUT" || next === "CLOSED") resolve(next);
    }));
    if (status !== "SUBSCRIBED") throw new Error("Realtime event channel could not be opened.");
    const result = await channel.send({ type: "broadcast", event, payload });
    if (result !== "ok") throw new Error("Realtime event could not be delivered.");
  } finally {
    await admin.removeChannel(channel);
  }
}
function safeReturnUrl(value: unknown, plan: string) {
  const fallbackPath = plan === "prepaid" ? "/host-meeting/new" : "/host-meeting";
  let url: URL;
  try { url = new URL(String(value ?? APP_URL + fallbackPath)); } catch { throw new Error("Invalid payment return URL."); }
  const allowed = (url.protocol === "https:" && ["venus-work.onrender.com", "venuswork.co.ke"].includes(url.hostname) && !url.port)
    || (url.protocol === "http:" && url.hostname === "localhost");
  if (!allowed || url.username || url.password || !["/host-meeting/new", "/host-meeting"].includes(url.pathname)) throw new Error("Payment return URL is not an approved Venus address.");
  url.search = ""; url.hash = "";
  return url.toString();
}
async function paystackInitialize(email: string, amountMinor: number, reference: string, returnUrl: string) {
  if (!PAYSTACK_SECRET) throw new Error("Paystack test mode is not configured. Meeting payments remain unavailable.");
  const res = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: { authorization: "Bearer " + PAYSTACK_SECRET, "content-type": "application/json" },
    body: JSON.stringify({
      email, amount: amountMinor, currency: "USD", reference,
      callback_url: returnUrl + (returnUrl.includes("?") ? "&" : "?") + "payment_reference=" + encodeURIComponent(reference),
      metadata: { service: "venus-host-meeting", reference },
    }),
  });
  const body = await res.json();
  if (!res.ok || !body.status || !body.data?.authorization_url) throw new Error(clean(body.message, 240) || "Paystack could not initialize this payment.");
  return body.data as { authorization_url: string; access_code: string; reference: string };
}
async function verifyPaystack(reference: string) {
  if (!PAYSTACK_SECRET) throw new Error("Paystack test mode is not configured.");
  const res = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), {
    headers: { authorization: "Bearer " + PAYSTACK_SECRET },
  });
  const body = await res.json();
  if (!res.ok || !body.status || !body.data) throw new Error("Paystack verification is temporarily unavailable.");
  return body.data as { status: string; amount: number; currency: string; reference: string; id: number; gateway_response: string };
}

function mpesaReadinessIssues(): string[] {
  const shortcode = Deno.env.get("MPESA_SHORTCODE") ?? "";
  const checks: Array<[string, boolean]> = [
    ["MPESA_ENV must be production", Deno.env.get("MPESA_ENV") === "production"],
    ["MPESA_TRANSACTION_TYPE must be CustomerBuyGoodsOnline", Deno.env.get("MPESA_TRANSACTION_TYPE") === "CustomerBuyGoodsOnline"],
    ["MPESA_CONSUMER_KEY is missing", Boolean(Deno.env.get("MPESA_CONSUMER_KEY"))],
    ["MPESA_CONSUMER_SECRET is missing", Boolean(Deno.env.get("MPESA_CONSUMER_SECRET"))],
    ["MPESA_SHORTCODE is missing", Boolean(shortcode)],
    ["MPESA_PARTYB must match MPESA_SHORTCODE", Boolean(shortcode && Deno.env.get("MPESA_PARTYB") === shortcode)],
    ["MPESA_PASSKEY is missing", Boolean(Deno.env.get("MPESA_PASSKEY"))],
    ["MPESA_CALLBACK_URL is missing", Boolean(Deno.env.get("MPESA_CALLBACK_URL"))],
    ["MPESA_CALLBACK_TOKEN is missing", Boolean(Deno.env.get("MPESA_CALLBACK_TOKEN"))],
  ];
  return checks.filter(([, passed]) => !passed).map(([issue]) => issue);
}

function mpesaProductionReady(): boolean {
  return mpesaReadinessIssues().length === 0;
}

async function providerIsEnabled(provider: "paystack" | "mpesa"): Promise<boolean> {
  const { data, error } = await admin.from("payment_provider_settings").select("enabled").eq("provider", provider).maybeSingle();
  if (error) throw error;
  return data?.enabled === true;
}

async function liveUsdKesRate(): Promise<{ rate: number; date: string }> {
  const res = await fetch("https://api.frankfurter.dev/v2/rates?base=USD&quotes=KES", { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error("The live USD/KES exchange rate is temporarily unavailable. Please try again shortly.");
  const rows = await res.json() as Array<{ base?: string; quote?: string; rate?: number; date?: string }>;
  if (!Array.isArray(rows)) throw new Error("The live USD/KES exchange rate response could not be validated.");
  const row = rows.find((item) => item.base === "USD" && item.quote === "KES");
  const rate = Number(row?.rate);
  const date = String(row?.date ?? "");
  if (!Number.isFinite(rate) || rate <= 0 || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date)) throw new Error("The live USD/KES exchange rate could not be validated.");
  return { rate, date };
}

async function startMeetingMpesa(intent: any, phoneInput: string) {
  const phone = normalizeMsisdn(phoneInput);
  if (!phone) throw new Error("Enter a valid Kenyan M-Pesa number, such as 0712345678.");
  if (Deno.env.get("MPESA_ENV") !== "production" || Deno.env.get("MPESA_TRANSACTION_TYPE") !== MPESA_BUY_GOODS_TYPE) {
    throw new Error("Daraja must be configured for production Buy Goods STK Push before meeting payments can start.");
  }
  const shortcode = Deno.env.get("MPESA_SHORTCODE") ?? "";
  const partyB = Deno.env.get("MPESA_PARTYB") ?? "";
  const passkey = Deno.env.get("MPESA_PASSKEY") ?? "";
  const callbackUrl = Deno.env.get("MPESA_CALLBACK_URL") ?? "";
  const callbackToken = Deno.env.get("MPESA_CALLBACK_TOKEN") ?? "";
  if (!shortcode || !partyB || partyB !== shortcode || !passkey || !callbackUrl || !callbackToken) {
    throw new Error("The Daraja Buy Goods configuration is incomplete. No payment was requested.");
  }
  const fx = await liveUsdKesRate();
  const amountUsd = Number(intent.amount_minor) / 100;
  const amountKes = Math.ceil(amountUsd * fx.rate);
  if (!Number.isSafeInteger(amountKes) || amountKes < 1 || amountKes > 250000) throw new Error("The converted M-Pesa amount is outside Safaricom's KSh 1–250,000 per-transaction limit.");
  const { error: fxError } = await admin.from("host_meeting_payment_intents").update({
    amount_kes: amountKes, fx_rate: fx.rate, fx_date: fx.date, phone_last4: phone.slice(-4),
  }).eq("id", intent.id).eq("status", "pending");
  if (fxError) throw fxError;
  const ts = mpesaTimestamp();
  const callback = `${callbackUrl}?token=${encodeURIComponent(callbackToken)}`;
  const res = await fetch(`${MPESA_BASE}/mpesa/stkpush/v1/processrequest`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await mpesaAccessToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      BusinessShortCode: shortcode,
      Password: mpesaPassword(shortcode, passkey, ts),
      Timestamp: ts,
      TransactionType: MPESA_BUY_GOODS_TYPE,
      Amount: amountKes,
      PartyA: phone,
      PartyB: partyB,
      PhoneNumber: phone,
      CallBackURL: callback,
      AccountReference: `VENUS${intent.id.replace(/-/g, "").slice(0, 7)}`,
      TransactionDesc: "VENUS MEETING",
    }),
  });
  const result = await res.json().catch(() => ({}));
  if (!res.ok || result.ResponseCode !== "0" || !result.CheckoutRequestID) {
    throw new Error(String(result.errorMessage ?? result.ResponseDescription ?? "Daraja could not start the STK prompt.").slice(0, 220));
  }
  const { error: saveError } = await admin.from("host_meeting_payment_intents").update({
    merchant_request_id: result.MerchantRequestID ?? null,
    checkout_request_id: result.CheckoutRequestID,
    gateway_response: "M-Pesa STK prompt sent",
  }).eq("id", intent.id);
  if (saveError) throw saveError;
  return { amountKes, fxRate: fx.rate, fxDate: fx.date };
}

// Close a meeting for everyone: settle metered billing, tell connected
// attendees, then mark it ended. Used by the host and by Venus admins.
type MeetingEndResult = {
  paymentUrl: string | null;
  paymentProvider?: "paystack" | "mpesa";
  paymentReference?: string;
  amountKes?: number;
  fxRate?: number;
  fxDate?: string;
  paymentStatus?: "pending" | "paid" | "failed" | "review_required";
  paymentMessage?: string;
};

async function startMeteredPayment(invoice: any, amountMinor: number, providerInput: unknown, phoneInput: unknown, isRetry = false): Promise<MeetingEndResult> {
  const provider = providerInput === "mpesa" ? "mpesa" : providerInput === "paystack" ? "paystack" : invoice.provider === "mpesa" ? "mpesa" : "paystack";
  const reference = isRetry ? "VENUSHM-" + base64url(randomBytes(24)) : invoice.reference;
  if (!await providerIsEnabled(provider)) throw new Error(`${provider === "mpesa" ? "M-Pesa" : "Paystack"} is disabled in Venus Admin.`);
  const { error: resetError } = await admin.from("host_meeting_payment_intents").update({
    amount_minor: amountMinor, provider, reference, status: "pending", checkout_url: null,
    checkout_request_id: null, merchant_request_id: null, gateway_response: null,
    amount_kes: null, fx_rate: null, fx_date: null, phone_last4: null,
    mpesa_receipt: null, gateway_transaction_id: null, verified_at: null,
  }).eq("id", invoice.id);
  if (resetError) throw resetError;
  if (provider === "mpesa") {
    const converted = await startMeetingMpesa({ ...invoice, amount_minor: amountMinor, provider, reference }, String(phoneInput ?? ""));
    return {
      paymentUrl: null, paymentProvider: "mpesa", paymentReference: reference,
      amountKes: converted.amountKes, fxRate: converted.fxRate, fxDate: converted.fxDate,
      paymentStatus: "pending", paymentMessage: "M-Pesa prompt sent. Enter your PIN on your phone; Venus will confirm the payment automatically.",
    };
  }
  const checkout = await paystackInitialize(invoice.customer_email, amountMinor, reference, invoice.return_url);
  const { error: checkoutError } = await admin.from("host_meeting_payment_intents")
    .update({ checkout_url: checkout.authorization_url }).eq("id", invoice.id);
  if (checkoutError) throw checkoutError;
  return { paymentUrl: checkout.authorization_url, paymentProvider: "paystack", paymentReference: reference, paymentStatus: "pending" };
}

async function endMeeting(meeting: any, by: string, providerInput?: unknown, phoneInput?: unknown): Promise<MeetingEndResult> {
  const { data: existingInvoice, error: invoiceError } = await admin.from("host_meeting_payment_intents").select("*")
    .eq("meeting_id", meeting.id).eq("plan", "metered").maybeSingle();
  if (invoiceError) throw invoiceError;
  const existingResult: MeetingEndResult = existingInvoice ? {
    paymentUrl: existingInvoice.checkout_url ?? null,
    paymentProvider: existingInvoice.provider === "mpesa" ? "mpesa" : "paystack",
    paymentReference: existingInvoice.reference,
    amountKes: existingInvoice.amount_kes ?? undefined,
    fxRate: existingInvoice.fx_rate ? Number(existingInvoice.fx_rate) : undefined,
    fxDate: existingInvoice.fx_date ?? undefined,
    paymentStatus: ["paid", "consumed"].includes(existingInvoice.status) ? "paid" : existingInvoice.status === "review_required" ? "review_required" : ["failed", "expired"].includes(existingInvoice.status) ? "failed" : "pending",
    paymentMessage: existingInvoice.provider === "mpesa" ? "M-Pesa payment request status is shown below." : undefined,
  } : { paymentUrl: null };

  if (meeting.status === "ended" || meeting.status === "expired") {
    if (existingInvoice && ["failed", "expired"].includes(existingInvoice.status)) {
      return await startMeteredPayment(existingInvoice, Number(existingInvoice.amount_minor), providerInput, phoneInput, true);
    }
    return existingResult;
  }

  const endedAt = new Date().toISOString();
  let result: MeetingEndResult = { paymentUrl: null };
  if (meeting.billing_plan === "metered" && existingInvoice) {
    if (!meeting.started_at) {
      // A metered room that never started has no billable duration.
      const { error: cancelError } = await admin.from("host_meeting_payment_intents")
        .update({ amount_minor: 0, status: "failed" }).eq("id", existingInvoice.id);
      if (cancelError) throw cancelError;
      const { error: meetingAmountError } = await admin.from("host_meetings").update({ billing_amount_minor: 0 }).eq("id", meeting.id);
      if (meetingAmountError) throw meetingAmountError;
    } else if (["paid", "consumed"].includes(existingInvoice.status)) {
      result = existingResult;
    } else if (existingInvoice.provider === "mpesa" && existingInvoice.checkout_request_id && existingInvoice.status === "pending") {
      // Never send a second STK prompt while a previous one is still pending.
      result = existingResult;
    } else if (existingInvoice.checkout_url && existingInvoice.status === "pending") {
      // Preserve an already-created Paystack checkout.
      result = existingResult;
    } else {
      const started = new Date(meeting.started_at).getTime();
      const minutes = Math.max(1, Math.ceil((Date.now() - started) / 60000));
      const amountMinor = Math.ceil(minutes * USD_PER_HOUR * 100 / 60);
      const { error: meetingAmountError } = await admin.from("host_meetings").update({ billing_amount_minor: amountMinor }).eq("id", meeting.id);
      if (meetingAmountError) throw meetingAmountError;
      result = await startMeteredPayment(existingInvoice, amountMinor, providerInput, phoneInput);
    }
  }

  // Send the final event while participants still have read access to
  // the events topic, then close the room in Postgres.
  await broadcast(meeting.id, "ended", { by, ...result });
  const { error: endError } = await admin.from("host_meetings").update({ status: "ended", ended_at: endedAt, updated_at: endedAt }).eq("id", meeting.id);
  if (endError) throw endError;
  return result;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405);
  const authorization = req.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return response({ error: "Sign in to continue." }, 401);
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return response({ error: "Your meeting session has expired. Please reconnect." }, 401);
  if (authData.user.is_anonymous === true) {
    return response({ error: "Sign in to your Venus account before hosting or joining a meeting." }, 403);
  }
  const userId = authData.user.id;

  let body: Json;
  try { body = await req.json(); } catch { return response({ error: "Invalid request body." }, 400); }
  const action = clean(body.action, 40);

  try {
    if (action === "config") {
      const turnUrls = (Deno.env.get("TURN_URLS") ?? "").split(",").map((url) => url.trim()).filter(Boolean);
      const turnUsername = Deno.env.get("TURN_USERNAME") ?? "";
      const turnCredential = Deno.env.get("TURN_CREDENTIAL") ?? "";
      const turnConfigured = turnUrls.length > 0 && Boolean(turnUsername && turnCredential);
      const iceServers: Array<{ urls: string[]; username?: string; credential?: string }> = [{ urls: ["stun:stun.l.google.com:19302"] }];
      if (turnConfigured) iceServers.push({ urls: turnUrls, username: turnUsername, credential: turnCredential });
      return response({ publicUrl: APP_URL, iceServers, turnConfigured, maxUploadMb: 25,
        payments: { mode: PAYSTACK_SECRET ? "paystack" : "disabled", usdPerHour: USD_PER_HOUR, maxPrepaidHours: MAX_PREPAID_HOURS, providers: { paystack: PAYSTACK_SECRET ? await providerIsEnabled("paystack") : false, mpesa: await providerIsEnabled("mpesa") && mpesaProductionReady() }, providerIssues: { mpesa: mpesaReadinessIssues() } } });
    }

    if (action === "get") {
      const code = clean(body.code, 16).toLowerCase();
      const { data: meeting, error } = await admin.from("host_meetings").select("*").eq("code", code).maybeSingle();
      if (error) throw error;
      if (!meeting) return response({ error: "That meeting could not be found. Check the link or code." }, 404);
      return response({ meeting: publicMeeting(meeting), url: APP_URL + "/host-meeting/meeting?code=" + encodeURIComponent(code) });
    }

    if (action === "payment-intent") {
      const plan = body.plan === "metered" ? "metered" : body.plan === "prepaid" ? "prepaid" : "";
      const requestedMinutes = Number(body.minutes);
      const legacyHours = Number(body.hours);
      const minutes = plan === "prepaid"
        ? Number.isInteger(requestedMinutes) ? requestedMinutes
          : Number.isInteger(legacyHours) ? legacyHours * 60 : null
        : null;
      const hours = minutes === null ? null : Number((minutes / 60).toFixed(6));
      const email = clean(body.email, 254).toLowerCase();
      const provider = plan === "metered" ? "paystack" : body.provider === "mpesa" ? "mpesa" : "paystack";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return response({ error: "Enter a valid billing email." }, 400);
      if (!plan || (plan === "prepaid" && (!Number.isInteger(minutes) || minutes! < 1 || minutes! > MAX_PREPAID_MINUTES))) return response({ error: "Choose a valid meeting duration between 1 and 480 minutes." }, 400);
      if (plan === "metered") {
        const paystackEnabled = await providerIsEnabled("paystack");
        const mpesaEnabled = await providerIsEnabled("mpesa");
        if (!paystackEnabled && !mpesaEnabled) return response({ error: "Enable Paystack or M-Pesa in Venus Admin before creating a metered meeting." }, 503);
      } else {
        if (!await providerIsEnabled(provider)) return response({ error: `${provider === "mpesa" ? "M-Pesa" : "Paystack"} is disabled in Venus Admin.` }, 503);
        if (provider === "paystack" && !PAYSTACK_SECRET) return response({ error: "Paystack is not configured for meeting payments." }, 402);
        if (provider === "mpesa" && (!Deno.env.get("MPESA_CONSUMER_KEY") || !Deno.env.get("MPESA_CONSUMER_SECRET"))) return response({ error: "Daraja credentials are not configured." }, 503);
      }
      const phone = provider === "mpesa" ? String(body.phone ?? "") : "";
      if (provider === "mpesa" && !normalizeMsisdn(phone)) return response({ error: "Enter a valid Kenyan M-Pesa number." }, 400);
      const amountMinor = plan === "prepaid" ? Math.round(minutes! * USD_PER_HOUR * 100 / 60) : 0;
      if (plan === "prepaid" && provider === "paystack" && amountMinor < MIN_PAYSTACK_AMOUNT_MINOR) {
        return response({ error: `Paystack USD payments require at least $2.00. Choose at least ${MIN_PAYSTACK_MINUTES} minutes or use M-Pesa.` }, 400);
      }
      const returnUrl = safeReturnUrl(body.returnUrl, plan);
      const reference = "VENUSHM-" + base64url(randomBytes(24));
      const { data: intent, error } = await admin.from("host_meeting_payment_intents").insert({
        user_id: userId, customer_email: email, plan, hours, amount_minor: amountMinor,
        currency: "USD", provider, reference, return_url: returnUrl, status: "pending",
      }).select("*").single();
      if (error) throw error;
      if (plan === "metered") return response({ intentId: intent.id, plan, hours: null, minutes: null, amountUsd: 0, status: "requires_payment", provider, reference });
      try {
        if (provider === "mpesa") {
          const converted = await startMeetingMpesa(intent, phone);
          return response({ intentId: intent.id, plan, hours, minutes, amountUsd: amountMinor / 100, amountKes: converted.amountKes, fxRate: converted.fxRate, fxDate: converted.fxDate, status: "requires_payment", provider, reference, message: "M-Pesa prompt sent. Enter your PIN on your phone; Venus will confirm the payment automatically." });
        }
        const checkout = await paystackInitialize(email, amountMinor, reference, returnUrl);
        await admin.from("host_meeting_payment_intents").update({ checkout_url: checkout.authorization_url }).eq("id", intent.id);
        return response({ intentId: intent.id, plan, hours, minutes, amountUsd: amountMinor / 100, status: "requires_payment", provider, reference, authorizationUrl: checkout.authorization_url });
      } catch (e) {
        await admin.from("host_meeting_payment_intents").update({ status: "failed", gateway_response: clean((e as Error).message, 200) }).eq("id", intent.id);
        throw e;
      }
    }

    if (action === "verify-payment") {
      const reference = clean(body.reference, 100);
      const { data: intent, error } = await admin.from("host_meeting_payment_intents").select("*").eq("reference", reference).eq("user_id", userId).maybeSingle();
      if (error) throw error;
      if (!intent) return response({ error: "Payment reference not found." }, 404);
      if (intent.status === "paid" || intent.status === "consumed") return response({ intentId: intent.id, status: "paid", reference });
      if (intent.provider === "mpesa") {
        if (intent.status === "review_required") return response({ intentId: intent.id, status: "review_required", reference, amountKes: intent.amount_kes ?? null, message: "M-Pesa payment needs manual review. Please contact Venus support." });
        return response({ intentId: intent.id, status: ["failed", "cancelled", "timeout"].includes(intent.status) ? "failed" : "pending", reference, amountKes: intent.amount_kes ?? null });
      }
      const transaction = await verifyPaystack(reference);
      if (transaction.reference !== reference || transaction.status !== "success" ||
          transaction.amount !== Number(intent.amount_minor) || transaction.currency !== intent.currency) {
        if (transaction.status === "success") {
          await admin.from("host_meeting_payment_intents").update({ status: "review_required", gateway_response: "Amount/currency/reference mismatch" }).eq("id", intent.id);
          return response({ error: "Payment needs manual review. Please contact Venus support." }, 409);
        }
        return response({ error: "Paystack has not confirmed this payment yet." }, 402);
      }
      const { error: updateError } = await admin.from("host_meeting_payment_intents").update({
        status: "paid", gateway_transaction_id: String(transaction.id), gateway_response: clean(transaction.gateway_response, 180), verified_at: new Date().toISOString(),
      }).eq("id", intent.id).in("status", ["pending", "failed"]);
      if (updateError) throw updateError;
      const { data: latestIntent, error: latestError } = await admin.from("host_meeting_payment_intents").select("status").eq("id", intent.id).single();
      if (latestError) throw latestError;
      if (!["paid", "consumed"].includes(latestIntent.status)) return response({ error: "Payment needs manual review before the room can be created." }, 409);
      return response({ intentId: intent.id, status: "paid", reference });
    }

    if (action === "create") {
      const title = clean(body.title, 120);
      const roomId = clean(body.roomId, 48);
      const password = String(body.password ?? "");
      const capacity = Number(body.capacity ?? 8);
      const plan = (body.billing as any)?.plan;
      const intentId = clean((body.billing as any)?.intentId, 64);
      const requestedMinutes = Number((body.billing as any)?.minutes);
      const legacyHours = Number((body.billing as any)?.hours);
      const minutes = plan === "prepaid"
        ? Number.isInteger(requestedMinutes) ? requestedMinutes
          : Number.isInteger(legacyHours) ? legacyHours * 60 : null
        : null;
      const hours = minutes === null ? null : Number((minutes / 60).toFixed(6));
      if (title.length < 2 || !/^[a-z0-9-]{2,48}$/.test(roomId) || password.length < 6 || password.length > 64 || !Number.isInteger(capacity) || capacity < 2 || capacity > 8) {
        return response({ error: "Check the meeting title, room, password and capacity." }, 400);
      }
      if (!["prepaid", "metered"].includes(plan) || !intentId) return response({ error: "A verified meeting payment plan is required." }, 402);
      if (plan === "prepaid" && (!Number.isInteger(minutes) || minutes! < 1 || minutes! > MAX_PREPAID_MINUTES)) {
        return response({ error: "Choose a valid prepaid meeting duration between 1 and 480 minutes." }, 400);
      }
      const passwordHash = await hashSecret(password);
      const hostKey = base64url(randomBytes(32));
      const hostHash = await hashSecret(hostKey);
      const args = {
        p_intent_id: intentId, p_user_id: userId, p_title: title, p_room_id: roomId,
        p_password_salt: passwordHash.salt, p_password_hash: passwordHash.hash,
        p_host_key_salt: hostHash.salt, p_host_key_hash: hostHash.hash,
        p_capacity: capacity,
        p_atmosphere: ["morning", "golden", "night"].includes(String(body.atmosphere)) ? body.atmosphere : "golden",
        p_appearance: clean(body.appearance, 40) || "venus", p_branding: clean(body.branding, 60),
        p_lobby: Boolean(body.lobby), p_entry: body.entry === "together" ? "together" : "individual",
        p_in_person: Boolean(body.inPerson), p_plan: plan, p_hours: hours,
      };
      let meeting: any = null;
      for (let attempt = 0; attempt < 8; attempt++) {
        const { data, error } = await admin.rpc("create_host_meeting", { ...args, p_code: generateCode() });
        if (!error) { meeting = data; break; }
        if (error.code === "23505" && attempt < 7) continue;
        if (String(error.message ?? "").includes("payment intent") || String(error.message ?? "").includes("Prepaid") || String(error.message ?? "").includes("Metered")) {
          return response({ error: "The payment intent is invalid, expired or already used. Please start again." }, 409);
        }
        throw error;
      }
      if (!meeting) throw new Error("A unique meeting code could not be generated. Please try again.");
      return response({ meeting: publicMeeting(meeting), hostKey, url: APP_URL + "/host-meeting/meeting?code=" + encodeURIComponent(meeting.code) }, 201);
    }

    if (action === "access") {
      const code = clean(body.code, 16).toLowerCase();
      const { data: meeting, error } = await admin.from("host_meetings").select("*").eq("code", code).maybeSingle();
      if (error) throw error;
      if (!meeting) return response({ error: "That meeting could not be found." }, 404);
      if (meeting.status === "ended" || meeting.status === "expired") return response({ error: "This meeting has ended." }, 410);
      if (meeting.ends_at && new Date(meeting.ends_at).getTime() < Date.now()) return response({ error: "The prepaid time for this meeting has ended." }, 410);
      let role: "host" | "guest" | null = null;
      const hostKeyInput = String(body.hostKey ?? "");
      const passwordInput = String(body.password ?? "");
      if (hostKeyInput) {
        if (hostKeyInput.length > 128) return response({ error: "That host key is not valid." }, 400);
        role = await verifySecret(hostKeyInput, meeting.host_key_salt, meeting.host_key_hash) ? "host" : null;
      } else if (passwordInput) {
        if (passwordInput.length < 6 || passwordInput.length > 64) return response({ error: "Enter the meeting password." }, 400);
        role = await verifySecret(passwordInput, meeting.password_salt, meeting.password_hash) ? "guest" : null;
      }
      if (!role) return response({ error: body.hostKey ? "That host key is not correct." : "That password is not correct." }, 401);
      const { data: existingParticipant, error: existingError } = await admin.from("host_meeting_participants").select("id,state,seat")
        .eq("meeting_id", meeting.id).eq("user_id", userId).maybeSingle();
      if (existingError) throw existingError;
      let seat = existingParticipant?.seat ?? 0;
      if (!existingParticipant) {
        const { count, error: countError } = await admin.from("host_meeting_participants").select("id", { count: "exact", head: true })
          .eq("meeting_id", meeting.id).in("state", ["waiting", "admitted"]);
        if (countError) throw countError;
        if ((count ?? 0) >= meeting.capacity) return response({ error: "This meeting has reached its participant capacity." }, 409);
        seat = count ?? 0;
      }
      const state = role === "host" || (!meeting.lobby && meeting.entry !== "together") ? "admitted" : "waiting";
      const { data: participant, error: participantError } = await admin.from("host_meeting_participants").upsert({
        meeting_id: meeting.id, user_id: userId, role, seat,
        display_name: role === "host" ? "Host" : "Guest", state, left_at: null, last_seen_at: new Date().toISOString(),
      }, { onConflict: "meeting_id,user_id" }).select("*").single();
      if (participantError) throw participantError;
      return response({ role, participant: publicParticipant(participant), meeting: publicMeeting(meeting), state });
    }

    // Venus admin moderation: owners, or staff granted "meetings.manage".
    // The caller does not need to be in the meeting. Every action is audited.
    if (["admin-end", "admin-remove", "admin-start", "admin-control"].includes(action)) {
      if (!hasAal2(req)) {
        return response({ error: "Complete multi-factor authentication before administrative meeting actions." }, 403);
      }
      const { data: access, error: accessError } = await userClient.rpc("my_staff_access");
      if (accessError) throw accessError;
      const allowed = access?.is_owner === true || (Array.isArray(access?.permissions) && access.permissions.includes("meetings.manage"));
      if (!allowed) return response({ error: "You need virtual meeting access to do that. Ask a Venus owner." }, 403);
      const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const meetingId = clean(body.meetingId, 64);
      if (!uuid.test(meetingId)) return response({ error: "Choose a meeting first." }, 400);
      const { data: target, error: targetError } = await admin.from("host_meetings").select("*").eq("id", meetingId).maybeSingle();
      if (targetError) throw targetError;
      if (!target) return response({ error: "Meeting not found." }, 404);
      const audit = async (auditAction: string, meta: Json) => {
        const { error } = await admin.from("audit_log").insert({ actor_id: userId, action: auditAction, entity: "host_meetings", entity_id: target.id, meta });
        if (error) throw error;
      };

      if (action === "admin-start") {
        if (target.status === "active") return response({ ok: true, alreadyStarted: true });
        if (target.status !== "scheduled") return response({ error: "Only a scheduled meeting can be started." }, 409);
        const startedAt = new Date().toISOString();
        const endsAt = target.billing_plan === "prepaid" && target.billing_hours
          ? new Date(Date.now() + target.billing_hours * 3600000).toISOString()
          : null;
        const { error: startError } = await admin.from("host_meetings").update({
          status: "active", started_at: startedAt, ends_at: endsAt, updated_at: startedAt,
        }).eq("id", target.id).eq("status", "scheduled");
        if (startError) throw startError;
        if (target.entry === "together") {
          const { data: waiting, error: waitingError } = await admin.from("host_meeting_participants")
            .select("id").eq("meeting_id", target.id).eq("state", "waiting");
          if (waitingError) throw waitingError;
          const { error: admitError } = await admin.from("host_meeting_participants")
            .update({ state: "admitted", left_at: null }).eq("meeting_id", target.id).eq("state", "waiting");
          if (admitError) throw admitError;
          for (const person of waiting ?? []) await broadcast(target.id, "admitted", { participantId: person.id });
        }
        await broadcast(target.id, "started", { startedAt, endsAt });
        await audit("ADMIN_START_MEETING", { code: target.code, started_at: startedAt, ends_at: endsAt });
        return response({ ok: true, startedAt, endsAt });
      }

      if (action === "admin-control") {
        if (target.status === "ended" || target.status === "expired") return response({ error: "This meeting has ended." }, 410);
        const kind = clean(body.kind, 32);
        const supported = ["admit", "reject", "remove", "admitAll", "muteAll", "lowerHands", "inPerson"];
        if (!supported.includes(kind)) return response({ error: "Unknown meeting control." }, 400);
        if ((kind === "muteAll" || kind === "lowerHands") && target.status !== "active") {
          return response({ error: "Live moderation controls are available only while the meeting is active." }, 409);
        }
        if (kind === "inPerson") {
          if (typeof body.on !== "boolean") return response({ error: "Choose whether in-person mode should be on or off." }, 400);
          const { error: modeError } = await admin.from("host_meetings")
            .update({ in_person: body.on, updated_at: new Date().toISOString() }).eq("id", target.id);
          if (modeError) throw modeError;
          await broadcast(target.id, "inPerson", { on: body.on, by: "a Venus administrator" });
          await audit("ADMIN_SET_IN_PERSON_MODE", { code: target.code, on: body.on });
          return response({ ok: true, inPerson: body.on });
        }
        if (kind === "muteAll" || kind === "lowerHands") {
          await broadcast(target.id, kind, {});
          await audit(kind === "muteAll" ? "ADMIN_MUTE_ALL_PARTICIPANTS" : "ADMIN_LOWER_ALL_HANDS", { code: target.code });
          return response({ ok: true });
        }
        if (kind === "admitAll") {
          const { data: waiting, error: lookupError } = await admin.from("host_meeting_participants")
            .select("id").eq("meeting_id", target.id).eq("state", "waiting");
          if (lookupError) throw lookupError;
          const { error: admitError } = await admin.from("host_meeting_participants")
            .update({ state: "admitted", left_at: null }).eq("meeting_id", target.id).eq("state", "waiting");
          if (admitError) throw admitError;
          for (const person of waiting ?? []) await broadcast(target.id, "admitted", { participantId: person.id });
          await audit("ADMIN_ADMIT_ALL_PARTICIPANTS", { code: target.code, count: waiting?.length ?? 0 });
          return response({ ok: true, admitted: waiting?.length ?? 0 });
        }
        const participantId = clean(body.participantId, 64);
        if (!uuid.test(participantId)) return response({ error: "Choose a participant first." }, 400);
        const { data: person, error: personError } = await admin.from("host_meeting_participants").select("*")
          .eq("id", participantId).eq("meeting_id", target.id).maybeSingle();
        if (personError) throw personError;
        if (!person) return response({ error: "Participant not found." }, 404);
        if (person.role === "host") return response({ error: "The host cannot be moderated from this control." }, 400);
        if (person.state === "removed" || person.state === "left") return response({ ok: true, alreadyGone: true });
        if ((kind === "admit" || kind === "reject") && person.state !== "waiting") {
          return response({ error: "Only a participant waiting in the lobby can be admitted or rejected." }, 409);
        }
        const nextState = kind === "admit" ? "admitted" : "removed";
        if (nextState === "removed") {
          await broadcast(target.id, kind === "reject" ? "rejected" : "removed", {
            participantId: person.id,
            message: kind === "reject" ? "A Venus administrator declined your request." : "A Venus administrator removed you from this meeting.",
          });
        }
        const { error: updateError } = await admin.from("host_meeting_participants").update({
          state: nextState, left_at: nextState === "removed" ? new Date().toISOString() : null,
        }).eq("id", person.id);
        if (updateError) throw updateError;
        if (nextState === "admitted") await broadcast(target.id, "admitted", { participantId: person.id });
        const auditAction = kind === "admit" ? "ADMIN_ADMIT_MEETING_PARTICIPANT"
          : kind === "reject" ? "ADMIN_REJECT_MEETING_PARTICIPANT" : "ADMIN_REMOVE_MEETING_PARTICIPANT";
        await audit(auditAction, { code: target.code, participant_id: person.id, display_name: person.display_name });
        return response({ ok: true });
      }

      if (action === "admin-end") {
        if (target.status === "ended" || target.status === "expired") return response({ ok: true, alreadyClosed: true });
        const result = await endMeeting(target, "a Venus administrator");
        await audit("ADMIN_END_MEETING", { code: target.code, previous_status: target.status });
        return response({ ok: true, ...result });
      }

      const participantId = clean(body.participantId, 64);
      if (!uuid.test(participantId)) return response({ error: "Choose a participant first." }, 400);
      const { data: person, error: personError } = await admin.from("host_meeting_participants").select("*")
        .eq("id", participantId).eq("meeting_id", target.id).maybeSingle();
      if (personError) throw personError;
      if (!person) return response({ error: "Participant not found." }, 404);
      if (person.role === "host") return response({ error: "End the meeting instead of removing its host." }, 400);
      if (person.state === "removed" || person.state === "left") return response({ ok: true, alreadyGone: true });
      if (target.status !== "ended" && target.status !== "expired") {
        await broadcast(target.id, "removed", { participantId: person.id, message: "A Venus administrator removed you from this meeting." });
      }
      const { error: removeError } = await admin.from("host_meeting_participants").update({ state: "removed", left_at: new Date().toISOString() }).eq("id", person.id);
      if (removeError) throw removeError;
      await audit("ADMIN_REMOVE_MEETING_PARTICIPANT", { code: target.code, participant_id: person.id, display_name: person.display_name });
      return response({ ok: true });
    }

    const code = clean(body.code, 16).toLowerCase();
    const { data: meeting, error: meetingError } = await admin.from("host_meetings").select("*").eq("code", code).maybeSingle();
    if (meetingError) throw meetingError;
    if (!meeting) return response({ error: "Meeting not found." }, 404);
    const { data: participant, error: participantError } = await admin.from("host_meeting_participants").select("*")
      .eq("meeting_id", meeting.id).eq("user_id", userId).in("state", ["waiting", "admitted"]).maybeSingle();
    if (participantError) throw participantError;
    if (!participant) return response({ error: "Join this meeting before sending actions." }, 403);

    if (action === "expire") {
      if (meeting.status === "ended") return response({ ok: true, expired: true });
      if (!meeting.ends_at || new Date(meeting.ends_at).getTime() > Date.now()) return response({ ok: true, expired: false });
      const endedAt = new Date().toISOString();
      // Keep the read-only events channel authorized long enough for every
      // connected attendee to receive the final expiry event.
      await broadcast(meeting.id, "ended", { by: "the Venus meeting timer", paymentUrl: null });
      const { error } = await admin.from("host_meetings").update({ status: "ended", ended_at: endedAt, updated_at: endedAt }).eq("id", meeting.id);
      if (error) throw error;
      return response({ ok: true, expired: true });
    }

    const endedActionAllowed = action === "history" || action === "attendance" || action === "file-url" ||
      (action === "host-action" && clean(body.kind, 32) === "end");
    if (meeting.status === "ended" && !endedActionAllowed) return response({ error: "This meeting has ended." }, 410);

    if (action === "identify") {
      const name = clean(body.name, 40);
      if (!name) return response({ error: "Enter your name." }, 400);
      const { data: updated, error } = await admin.from("host_meeting_participants").update({
        display_name: name, avatar: typeof body.avatar === "object" && body.avatar ? body.avatar : {},
        last_seen_at: new Date().toISOString(),
      }).eq("id", participant.id).select("*").single();
      if (error) throw error;
      await broadcast(meeting.id, "participant-updated", { participant: publicParticipant(updated) });
      return response({ participant: publicParticipant(updated) });
    }

    if (action === "history") {
      const [{ data: participants }, { data: messages }] = await Promise.all([
        admin.from("host_meeting_participants").select("*").eq("meeting_id", meeting.id).in("state", ["waiting", "admitted"]),
        admin.from("host_meeting_messages").select("*").eq("meeting_id", meeting.id).order("id").limit(300),
      ]);
      return response({ participants: (participants ?? []).map(publicParticipant), messages: messages ?? [], meeting: publicMeeting(meeting) });
    }

    if (action === "leave") {
      const leftAt = new Date().toISOString();
      const { error } = await admin.from("host_meeting_participants").update({ state: "left", left_at: leftAt }).eq("id", participant.id);
      if (error) throw error;
      await broadcast(meeting.id, "participant-left", { participantId: participant.id });
      return response({ ok: true });
    }

    if (action === "attendance") {
      if (participant.role !== "host") return response({ error: "Only the host can view attendance." }, 403);
      const { data: rows, error } = await admin.from("host_meeting_participants").select("*").eq("meeting_id", meeting.id).order("joined_at");
      if (error) throw error;
      return response({ records: (rows ?? []).map((p: any) => ({
        name: p.display_name, role: p.role, joinedAt: new Date(p.joined_at).getTime(),
        leftAt: p.left_at ? new Date(p.left_at).getTime() : null,
      })) });
    }

    if (action === "file-record") {
      if (participant.state !== "admitted") return response({ error: "Wait until the host admits you." }, 403);
      const storagePath = clean(body.storagePath, 220);
      const fileName = clean(body.fileName, 160);
      const mimeType = clean(body.mimeType, 80);
      const sizeBytes = Number(body.sizeBytes);
      if (!storagePath.startsWith(meeting.id + "/") || !fileName || !["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif"].includes(mimeType) || !Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > 26214400) {
        return response({ error: "That upload is not valid for this meeting." }, 400);
      }
      const { data: file, error } = await admin.from("host_meeting_files").insert({
        meeting_id: meeting.id, participant_id: participant.id, storage_path: storagePath,
        file_name: fileName, mime_type: mimeType, size_bytes: sizeBytes,
      }).select("id").single();
      if (error) throw error;
      return response({ fileId: file.id });
    }

    if (action === "file-url") {
      const fileId = clean(body.fileId, 64);
      const { data: file, error } = await admin.from("host_meeting_files").select("storage_path,mime_type")
        .eq("id", fileId).eq("meeting_id", meeting.id).maybeSingle();
      if (error) throw error;
      if (!file) return response({ error: "File not available." }, 404);
      const { data: signed, error: signedError } = await admin.storage.from("host-meeting-files").createSignedUrl(file.storage_path, 300);
      if (signedError) throw signedError;
      return response({ url: signed.signedUrl, mimeType: file.mime_type });
    }

    if (action === "chat") {
      if (participant.state !== "admitted") return response({ error: "Wait until the host admits you." }, 403);
      const text = clean(body.text, 2000);
      if (!text) return response({ error: "Message cannot be empty." }, 400);
      const { data: message, error } = await admin.from("host_meeting_messages").insert({
        meeting_id: meeting.id, participant_id: participant.id, kind: "chat",
        payload: { from: participant.id, name: participant.display_name, text },
      }).select("*").single();
      if (error) throw error;
      await broadcast(meeting.id, "chat", { entry: { id: message.id, from: participant.id, name: participant.display_name, text, at: message.created_at } });
      return response({ ok: true });
    }

    if (action === "host-action") {
      if (participant.role !== "host") return response({ error: "Only the host can do that." }, 403);
      const kind = clean(body.kind, 32);
      if (kind === "start") {
        const startedAt = meeting.started_at ?? new Date().toISOString();
        const endsAt = meeting.billing_plan === "prepaid" && meeting.billing_hours ? new Date(new Date(startedAt).getTime() + meeting.billing_hours * 3600000).toISOString() : null;
        const { error } = await admin.from("host_meetings").update({ status: "active", started_at: startedAt, ends_at: endsAt, updated_at: new Date().toISOString() }).eq("id", meeting.id);
        if (error) throw error;
        if (meeting.entry === "together") {
          const { data: waiting, error: waitingError } = await admin.from("host_meeting_participants").select("id").eq("meeting_id", meeting.id).eq("state", "waiting");
          if (waitingError) throw waitingError;
          const { error: admitError } = await admin.from("host_meeting_participants").update({ state: "admitted" }).eq("meeting_id", meeting.id).eq("state", "waiting");
          if (admitError) throw admitError;
          for (const target of waiting ?? []) await broadcast(meeting.id, "admitted", { participantId: target.id });
        }
        await broadcast(meeting.id, "started", { startedAt, endsAt });
        return response({ ok: true });
      }
      if (kind === "end") return response({ ok: true, ...(await endMeeting(meeting, participant.display_name, body.provider, body.phone)) });
      const targetId = clean(body.participantId, 64);
      if (["admit", "reject", "remove", "muteAll", "lowerHands", "inPerson", "admitAll"].includes(kind)) {
        if (kind === "inPerson") {
          const on = Boolean(body.on);
          const { error } = await admin.from("host_meetings").update({ in_person: on, updated_at: new Date().toISOString() }).eq("id", meeting.id);
          if (error) throw error;
          await broadcast(meeting.id, "inPerson", { on, by: participant.display_name });
          return response({ ok: true });
        }
        if (kind === "admitAll") {
          const { data: waiting, error: lookupError } = await admin.from("host_meeting_participants").select("id").eq("meeting_id", meeting.id).eq("state", "waiting");
          if (lookupError) throw lookupError;
          const { error } = await admin.from("host_meeting_participants").update({ state: "admitted" }).eq("meeting_id", meeting.id).eq("state", "waiting");
          if (error) throw error;
          for (const target of waiting ?? []) await broadcast(meeting.id, "admitted", { participantId: target.id });
          return response({ ok: true });
        }
        if (kind === "muteAll" || kind === "lowerHands") {
          await broadcast(meeting.id, kind, {});
          return response({ ok: true });
        }
        const { data: target, error } = await admin.from("host_meeting_participants").select("*").eq("id", targetId).eq("meeting_id", meeting.id).maybeSingle();
        if (error) throw error;
        if (!target) return response({ error: "Participant not found." }, 404);
        const state = kind === "admit" ? "admitted" : kind === "reject" ? "removed" : "removed";
        if (state === "removed") {
          // Deliver the final removal event before RLS revokes the attendee's
          // read access to the events topic.
          await broadcast(meeting.id, kind === "reject" ? "rejected" : "removed", {
            participantId: target.id,
            message: kind === "reject" ? "The host declined your request." : "The host removed you from this meeting.",
          });
        }
        const { error: updateError } = await admin.from("host_meeting_participants").update({ state, left_at: state === "removed" ? new Date().toISOString() : null }).eq("id", target.id);
        if (updateError) throw updateError;
        if (state === "admitted") await broadcast(meeting.id, "admitted", { participantId: target.id });
        return response({ ok: true });
      }
      return response({ error: "Unknown host action." }, 400);
    }

    return response({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error("[host-meeting]", error);
    return response({ error: clean((error as Error)?.message, 240) || "Meeting service error." }, 500);
  }
});

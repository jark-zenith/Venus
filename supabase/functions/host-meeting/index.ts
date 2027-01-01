import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { hasAal2 } from "../_shared/jwt-aal.js";
import { normalizeMsisdn, mpesaConfigurationIssues, queryStkPush, startBuyGoodsStkPush } from "../_shared/mpesa.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP_URL = (Deno.env.get("VENUS_PUBLIC_URL") ?? "https://venus-work.onrender.com").replace(/\/$/, "");
const USD_PER_HOUR = 5;
const MAX_PREPAID_HOURS = 8;
const MAX_PREPAID_MINUTES = MAX_PREPAID_HOURS * 60;
const MAX_MEETING_CAPACITY = 8;
const MAX_METERED_MINUTES = 8 * 60;
const SIGNED_FILE_URL_SECONDS = 600;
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

async function hasAdminFreeHostAccess(userId: string, email: unknown): Promise<boolean> {
  if (String(email ?? "").trim().toLowerCase() !== "jarkpruden@gmail.com") return false;
  const { data, error } = await admin.from("admin_users").select("user_id").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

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
function mpesaReadinessIssues(): string[] {
  return mpesaConfigurationIssues();
}

function mpesaProductionReady(): boolean {
  return mpesaReadinessIssues().length === 0;
}

async function providerIsEnabled(provider: "mpesa"): Promise<boolean> {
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
  if (!phone) throw Object.assign(new Error("Enter a valid Kenyan M-Pesa number, such as 0712345678."), { status: 400 });
  const fx = await liveUsdKesRate();
  const amountUsd = Number(intent.amount_minor) / 100;
  const amountKes = Math.ceil(amountUsd * fx.rate);
  if (!Number.isSafeInteger(amountKes) || amountKes < 1 || amountKes > 250000) {
    throw Object.assign(new Error("The converted M-Pesa amount is outside Safaricom's KSh 1–250,000 per-transaction limit."), { status: 400 });
  }
  const { error: fxError } = await admin.from("host_meeting_payment_intents").update({
    amount_kes: amountKes, fx_rate: fx.rate, fx_date: fx.date, phone_last4: phone.slice(-4),
  }).eq("id", intent.id).eq("status", "pending");
  if (fxError) throw fxError;
  const stk = await startBuyGoodsStkPush({
    amountKes, phone, accountReference: "VENUS" + String(intent.id).replace(/-/g, "").slice(0, 7),
    transactionDesc: "VENUS MEET",
  });
  const { error: saveError } = await admin.from("host_meeting_payment_intents").update({
    merchant_request_id: stk.merchantRequestId,
    checkout_request_id: stk.checkoutRequestId,
    gateway_response: "M-Pesa STK prompt sent",
  }).eq("id", intent.id);
  if (saveError) throw saveError;
  try {
    const { data: stored } = await admin.from("mpesa_callbacks").select("payload").eq("checkout_request_id", stk.checkoutRequestId);
    const hasSuccess = (stored ?? []).some((row) => row.payload?.Body?.stkCallback?.ResultCode === 0);
    if (!hasSuccess || (await queryStkPush(stk.checkoutRequestId)).confirmed) {
      const { error: reconcileError } = await admin.rpc("reconcile_stored_host_meeting_mpesa_callbacks", {
        p_checkout_request_id: stk.checkoutRequestId,
      });
      if (reconcileError) console.error("[host-meeting] stored M-Pesa callback reconcile failed", reconcileError);
    }
  } catch (error) {
    console.error("[host-meeting] Daraja confirmation before stored reconcile failed", error instanceof Error ? error.message : "unknown");
  }
  return { amountKes, fxRate: fx.rate, fxDate: fx.date };
}

async function unusedMeetingPayments(userId: string) {
  const { data, error } = await admin.from("host_meeting_payment_intents")
    .select("id,plan,hours,amount_minor,status,reference,amount_kes,fx_rate,fx_date,expires_at,checkout_request_id,created_at")
    .eq("user_id", userId)
    .is("meeting_id", null)
    .in("status", ["pending", "awaiting_confirmation", "paid", "needs_review", "review_required"])
    .order("created_at", { ascending: false });
  if (error) throw error;
  const now = Date.now();
  // Intent rows expire after one hour, but Daraja confirmation can still be
  // retried for 24 hours. Keep awaiting_confirmation (and review) in flight
  // until reconcile marks the payment paid, failed, or review_required.
  return (data ?? []).filter((intent) =>
    intent.status === "paid"
    || intent.status === "awaiting_confirmation"
    || intent.status === "needs_review"
    || intent.status === "review_required"
    || new Date(intent.expires_at).getTime() > now
  );
}

async function unpaidMeteredInvoice(userId: string) {
  const { data, error } = await admin.from("host_meeting_payment_intents")
    .select("id,reference,status,amount_minor,amount_kes,meeting_id")
    .eq("user_id", userId)
    .eq("plan", "metered")
    .not("meeting_id", "is", null)
    .in("status", ["unpaid", "failed", "pending", "awaiting_confirmation", "needs_review", "review_required"])
    .gt("amount_minor", 0)
    .order("created_at", { ascending: false });
  if (error) throw error;
  for (const invoice of data ?? []) {
    const { data: meeting, error: meetingError } = await admin.from("host_meetings").select("status").eq("id", invoice.meeting_id).maybeSingle();
    if (meetingError) throw meetingError;
    if (meeting && ["ended", "expired"].includes(meeting.status)) return invoice;
  }
  return null;
}

async function broadcastLobby(meetingId: string, participantId: string, event: string, payload: Json) {
  const channel = admin.channel("meeting:" + meetingId + ":lobby:" + participantId, { config: { private: true } });
  try {
    const status = await new Promise<string>((resolve) => channel.subscribe((next) => {
      if (next === "SUBSCRIBED" || next === "CHANNEL_ERROR" || next === "TIMED_OUT" || next === "CLOSED") resolve(next);
    }));
    if (status !== "SUBSCRIBED") return;
    await channel.send({ type: "broadcast", event, payload });
  } finally {
    await admin.removeChannel(channel);
  }
}

async function notifyWaiting(meetingId: string, event: string, payload: Json) {
  const { data: waiting, error } = await admin.from("host_meeting_participants").select("id").eq("meeting_id", meetingId).eq("state", "waiting");
  if (error) throw error;
  for (const person of waiting ?? []) await broadcastLobby(meetingId, person.id, event, payload);
}

// Close a meeting for everyone: settle metered billing, tell connected
// attendees, then mark it ended. Used by the host and by Venus admins.
type MeetingEndResult = {
  paymentUrl: string | null;
  paymentProvider?: "mpesa";
  paymentReference?: string;
  amountKes?: number;
  fxRate?: number;
  fxDate?: string;
  paymentStatus?: "pending" | "awaiting_confirmation" | "paid" | "failed" | "review_required" | "unpaid" | "needs_review";
  paymentMessage?: string;
};

async function startMeteredPayment(invoice: any, amountMinor: number, phoneInput: unknown, isRetry = false): Promise<MeetingEndResult> {
  if (invoice.status === "awaiting_confirmation") {
    return {
      paymentUrl: null, paymentProvider: "mpesa", paymentReference: invoice.reference,
      amountKes: invoice.amount_kes ?? undefined, fxRate: invoice.fx_rate ? Number(invoice.fx_rate) : undefined,
      fxDate: invoice.fx_date ?? undefined, paymentStatus: "awaiting_confirmation",
      paymentMessage: "We've received your M-Pesa payment and are confirming it. No need to pay again.",
    };
  }
  if (!await providerIsEnabled("mpesa")) throw Object.assign(new Error("M-Pesa is disabled in Venus Admin."), { status: 503 });
  const issues = mpesaReadinessIssues();
  if (issues.length) throw Object.assign(new Error("M-Pesa production configuration is incomplete: " + issues.join("; ")), { status: 503, issues });
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 1) throw Object.assign(new Error("The meeting duration produced an invalid payment amount."), { status: 400 });
  const reference = isRetry ? "VENUSHM-" + base64url(randomBytes(24)) : invoice.reference;
  const { error: resetError } = await admin.from("host_meeting_payment_intents").update({
    amount_minor: amountMinor, provider: "mpesa", reference, status: "pending", checkout_url: null,
    checkout_request_id: null, merchant_request_id: null, gateway_response: null,
    amount_kes: null, fx_rate: null, fx_date: null, phone_last4: null,
    mpesa_receipt: null, gateway_transaction_id: null, verified_at: null,
  }).eq("id", invoice.id);
  if (resetError) throw resetError;
  try {
    const converted = await startMeetingMpesa({ ...invoice, amount_minor: amountMinor, provider: "mpesa", reference }, String(phoneInput ?? ""));
    return {
      paymentUrl: null, paymentProvider: "mpesa", paymentReference: reference,
      amountKes: converted.amountKes, fxRate: converted.fxRate, fxDate: converted.fxDate,
      paymentStatus: "pending", paymentMessage: "M-Pesa prompt sent. Enter your PIN on your phone; Venus will confirm the payment automatically.",
    };
  } catch (error) {
    const message = clean((error as Error)?.message, 200) || "M-Pesa STK request failed.";
    await admin.from("host_meeting_payment_intents").update({ status: "failed", gateway_response: message }).eq("id", invoice.id).eq("status", "pending");
    throw error;
  }
}

async function endMeeting(meeting: any, by: string, phoneInput?: unknown): Promise<MeetingEndResult> {
  const { data: existingInvoice, error: invoiceError } = await admin.from("host_meeting_payment_intents").select("*")
    .eq("meeting_id", meeting.id).eq("plan", "metered").maybeSingle();
  if (invoiceError) throw invoiceError;
  const existingResult: MeetingEndResult = existingInvoice ? {
    paymentUrl: existingInvoice.checkout_url ?? null,
    paymentProvider: existingInvoice.provider === "mpesa" ? "mpesa" : undefined,
    paymentReference: existingInvoice.reference,
    amountKes: existingInvoice.amount_kes ?? undefined,
    fxRate: existingInvoice.fx_rate ? Number(existingInvoice.fx_rate) : undefined,
    fxDate: existingInvoice.fx_date ?? undefined,
    paymentStatus: ["paid", "consumed"].includes(existingInvoice.status) ? "paid" : existingInvoice.status === "review_required" || existingInvoice.status === "needs_review" ? "review_required" : existingInvoice.status === "unpaid" ? "unpaid" : ["failed", "expired"].includes(existingInvoice.status) ? "failed" : existingInvoice.status === "awaiting_confirmation" ? "awaiting_confirmation" : "pending",
    paymentMessage: existingInvoice.status === "awaiting_confirmation" ? "We've received your M-Pesa payment and are confirming it. No need to pay again." : existingInvoice.provider === "mpesa" ? "M-Pesa payment request status is shown below." : undefined,
  } : { paymentUrl: null };

  if (meeting.status === "ended" || meeting.status === "expired") {
    if (existingInvoice && ["failed", "expired", "unpaid"].includes(existingInvoice.status) && Number(existingInvoice.amount_minor) > 0) {
      if (!String(phoneInput ?? "").trim()) {
        return {
          ...existingResult,
          paymentStatus: existingInvoice.status === "unpaid" ? "unpaid" : "failed",
          paymentMessage: "This meeting has ended. Enter an M-Pesa number to pay the unpaid invoice.",
        };
      }
      try {
        return await startMeteredPayment(existingInvoice, Number(existingInvoice.amount_minor), phoneInput, true);
      } catch (error) {
        await admin.from("host_meeting_payment_intents").update({
          status: "unpaid", gateway_response: clean((error as Error)?.message, 200) || "M-Pesa STK request failed.",
        }).eq("id", existingInvoice.id).in("status", ["pending", "failed", "unpaid", "expired"]);
        return {
          paymentUrl: null, paymentProvider: "mpesa", paymentReference: existingInvoice.reference,
          paymentStatus: "unpaid",
          paymentMessage: "The meeting is closed. The invoice is unpaid and can be paid later.",
        };
      }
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
    } else if (existingInvoice.provider === "mpesa" && existingInvoice.checkout_request_id && (existingInvoice.status === "pending" || existingInvoice.status === "awaiting_confirmation")) {
      // Never send a second STK prompt while a previous one is still pending or awaiting Daraja confirmation.
      result = existingResult;
    } else if (existingInvoice.provider !== "mpesa" && existingInvoice.checkout_url && existingInvoice.status === "pending") {
      result = {
        paymentUrl: null, paymentStatus: "unpaid", paymentReference: existingInvoice.reference,
        paymentMessage: "An older payment request needs Venus reconciliation. The meeting is closed.",
      };
      await admin.from("host_meeting_payment_intents").update({ status: "unpaid" }).eq("id", existingInvoice.id);
    } else {
      const started = new Date(meeting.started_at).getTime();
      const elapsedMinutes = Math.max(1, Math.ceil((Date.now() - started) / 60000));
      const minutes = Math.min(MAX_METERED_MINUTES, elapsedMinutes);
      const amountMinor = Math.ceil(minutes * USD_PER_HOUR * 100 / 60);
      const { error: meetingAmountError } = await admin.from("host_meetings").update({ billing_amount_minor: amountMinor }).eq("id", meeting.id);
      if (meetingAmountError) throw meetingAmountError;
      const { error: invoiceAmountError } = await admin.from("host_meeting_payment_intents")
        .update({ amount_minor: amountMinor, status: "unpaid" }).eq("id", existingInvoice.id);
      if (invoiceAmountError) throw invoiceAmountError;
      result = {
        paymentUrl: null, paymentProvider: "mpesa", paymentReference: existingInvoice.reference,
        paymentStatus: "unpaid",
        paymentMessage: "The meeting has ended. Pay the invoice with M-Pesa when you are ready.",
      };
      if (String(phoneInput ?? "").trim()) {
        try {
          result = await startMeteredPayment({ ...existingInvoice, amount_minor: amountMinor, status: "unpaid" }, amountMinor, phoneInput);
        } catch (error) {
          const message = clean((error as Error)?.message, 200) || "M-Pesa STK request failed.";
          await admin.from("host_meeting_payment_intents").update({ status: "unpaid", gateway_response: message }).eq("id", existingInvoice.id);
          result = {
            paymentUrl: null, paymentProvider: "mpesa", paymentReference: existingInvoice.reference,
            paymentStatus: "unpaid",
            paymentMessage: "The meeting has ended. The M-Pesa prompt could not be sent; pay the unpaid invoice later.",
          };
        }
      }
    }
  }

  // Notify attendees while they still have read access, then close the room
  // even if payment could not start.
  await notifyWaiting(meeting.id, "ended", { by, ...result });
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
      const freeHostAccess = await hasAdminFreeHostAccess(userId, authData.user.email);
      return response({ publicUrl: APP_URL, iceServers, turnConfigured, maxUploadMb: 50,
        payments: { freeHostAccess, mode: await providerIsEnabled("mpesa") && mpesaProductionReady() ? "mpesa" : "disabled", usdPerHour: USD_PER_HOUR, maxPrepaidHours: MAX_PREPAID_HOURS, providers: { mpesa: await providerIsEnabled("mpesa") && mpesaProductionReady() }, providerIssues: { mpesa: mpesaReadinessIssues() } } });
    }

    if (action === "open-payments") {
      const payments = await unusedMeetingPayments(userId);
      const unpaid = await unpaidMeteredInvoice(userId);
      return response({
        payments: payments.map((intent) => ({
          intentId: intent.id,
          plan: intent.plan,
          hours: intent.hours == null ? null : Number(intent.hours),
          minutes: intent.hours == null ? null : Math.round(Number(intent.hours) * 60),
          amountUsd: Number(intent.amount_minor ?? 0) / 100,
          status: intent.status === "paid" ? "paid" : intent.status === "needs_review" || intent.status === "review_required" ? "review_required" : intent.status === "awaiting_confirmation" ? "awaiting_confirmation" : "pending",
          reference: intent.reference,
          amountKes: intent.amount_kes ?? null,
          fxRate: intent.fx_rate ? Number(intent.fx_rate) : null,
          fxDate: intent.fx_date ?? null,
        })),
        unpaidInvoice: unpaid ? {
          intentId: unpaid.id, reference: unpaid.reference, status: unpaid.status,
          amountUsd: Number(unpaid.amount_minor ?? 0) / 100, amountKes: unpaid.amount_kes ?? null,
        } : null,
      });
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
      const provider = "mpesa";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return response({ error: "Enter a valid billing email." }, 400);
      if (!plan || (plan === "prepaid" && (!Number.isInteger(minutes) || minutes! < 1 || minutes! > MAX_PREPAID_MINUTES))) return response({ error: "Choose a valid meeting duration between 1 and 480 minutes." }, 400);
      if (!await providerIsEnabled("mpesa")) return response({ error: "M-Pesa is disabled in Venus Admin.", providerIssues: mpesaReadinessIssues() }, 503);
      if (!mpesaProductionReady()) return response({ error: "M-Pesa production configuration is not ready.", providerIssues: mpesaReadinessIssues() }, 503);
      if (plan === "metered") {
        const unpaid = await unpaidMeteredInvoice(userId);
        if (unpaid) return response({ error: "Pay the unpaid metered meeting invoice before hosting another metered meeting.", unpaidInvoice: unpaid }, 409);
      }
      const reusable = (await unusedMeetingPayments(userId)).find((intent) => intent.plan === plan && (intent.status === "paid" || plan !== "prepaid" || Number(intent.hours) === hours));
      if (reusable) {
        if (reusable.status === "needs_review" || reusable.status === "review_required") {
          return response({ intentId: reusable.id, plan, hours, minutes, amountUsd: Number(reusable.amount_minor ?? 0) / 100, status: "review_required", provider, reference: reusable.reference, message: "This payment needs manual review. Please contact Venus support before paying again." }, 409);
        }
        if (reusable.status === "awaiting_confirmation") {
          return response({
            intentId: reusable.id, plan, hours: reusable.hours == null ? null : Number(reusable.hours),
            minutes: reusable.hours == null ? null : Math.round(Number(reusable.hours) * 60),
            amountUsd: Number(reusable.amount_minor ?? 0) / 100, amountKes: reusable.amount_kes ?? undefined,
            fxRate: reusable.fx_rate ? Number(reusable.fx_rate) : undefined, fxDate: reusable.fx_date ?? undefined,
            status: "awaiting_confirmation", provider, reference: reusable.reference,
            message: "We've received your M-Pesa payment and are confirming it. No need to pay again.",
          }, 202);
        }
        return response({
          intentId: reusable.id, plan, hours: reusable.hours == null ? null : Number(reusable.hours),
          minutes: reusable.hours == null ? null : Math.round(Number(reusable.hours) * 60),
          amountUsd: Number(reusable.amount_minor ?? 0) / 100, amountKes: reusable.amount_kes ?? undefined,
          fxRate: reusable.fx_rate ? Number(reusable.fx_rate) : undefined, fxDate: reusable.fx_date ?? undefined,
          status: reusable.status === "paid" ? "paid" : "requires_payment", provider, reference: reusable.reference,
          message: reusable.status === "paid" ? "This payment is already confirmed. Continue without paying again." : "An M-Pesa payment is already pending. Check that payment instead of starting another.",
        });
      }
      const phone = plan === "prepaid" ? String(body.phone ?? "") : "";
      if (plan === "prepaid" && !normalizeMsisdn(phone)) return response({ error: "Enter a valid Kenyan M-Pesa number." }, 400);
      const amountMinor = plan === "prepaid" ? Math.ceil(minutes! * USD_PER_HOUR * 100 / 60) : 0;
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
        return response({ error: "M-Pesa checkout could not be prepared." }, 503);
      } catch (e) {
        const { data: current } = await admin.from("host_meeting_payment_intents").select("checkout_request_id,status").eq("id", intent.id).maybeSingle();
        if (!current?.checkout_request_id && current?.status === "pending") {
          await admin.from("host_meeting_payment_intents").update({ status: "failed", gateway_response: clean((e as Error).message, 200) }).eq("id", intent.id).eq("status", "pending");
        }
        throw e;
      }
    }

    if (action === "verify-payment") {
      const reference = clean(body.reference, 100);
      const { data: intent, error } = await admin.from("host_meeting_payment_intents").select("*").eq("reference", reference).eq("user_id", userId).maybeSingle();
      if (error) throw error;
      if (!intent) return response({ error: "Payment reference not found." }, 404);
      if (intent.checkout_request_id) {
        try {
          const { data: stored } = await admin.from("mpesa_callbacks").select("payload").eq("checkout_request_id", intent.checkout_request_id);
          const hasSuccess = (stored ?? []).some((row) => row.payload?.Body?.stkCallback?.ResultCode === 0);
          if (!hasSuccess || (await queryStkPush(intent.checkout_request_id)).confirmed) {
            const { error: reconcileError } = await admin.rpc("reconcile_stored_host_meeting_mpesa_callbacks", { p_checkout_request_id: intent.checkout_request_id });
            if (reconcileError) console.error("[host-meeting] verify reconcile failed", reconcileError);
          }
        } catch (error) {
          console.error("[host-meeting] Daraja confirmation before verify reconcile failed", error instanceof Error ? error.message : "unknown");
        }
        const refreshed = await admin.from("host_meeting_payment_intents").select("*").eq("id", intent.id).maybeSingle();
        if (refreshed.data) Object.assign(intent, refreshed.data);
      }
      if (intent.status === "paid" || intent.status === "consumed") return response({ intentId: intent.id, status: "paid", reference });
      if (intent.provider === "mpesa") {
        if (intent.status === "review_required" || intent.status === "needs_review") return response({ intentId: intent.id, status: "review_required", reference, amountKes: intent.amount_kes ?? null, message: "M-Pesa payment needs manual review. Please contact Venus support." });
        if (intent.status === "awaiting_confirmation") return response({ intentId: intent.id, status: "awaiting_confirmation", reference, amountKes: intent.amount_kes ?? null, message: "We've received your M-Pesa payment and are confirming it. No need to pay again." }, 202);
        return response({ intentId: intent.id, status: ["failed", "cancelled", "timeout", "expired", "unpaid"].includes(intent.status) ? "failed" : "pending", reference, amountKes: intent.amount_kes ?? null });
      }
      if (["failed", "cancelled", "timeout", "expired"].includes(intent.status)) {
        return response({ intentId: intent.id, status: "failed", reference, message: "The previous payment attempt did not complete. Start a new M-Pesa attempt." }, 402);
      }
      const message = "This is a legacy payment attempt from a disabled provider. Contact Venus for manual reconciliation before retrying. Do not pay again until it is reviewed.";
      const { error: reviewError } = await admin.from("host_meeting_payment_intents").update({
        status: "review_required", gateway_response: message,
      }).eq("id", intent.id).eq("status", "pending");
      if (reviewError) throw reviewError;
      return response({ intentId: intent.id, status: "review_required", reference, amountKes: intent.amount_kes ?? null, message }, 409);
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
      if (title.length < 2 || !/^[a-z0-9-]{2,48}$/.test(roomId) || password.length < 6 || password.length > 64 || !Number.isInteger(capacity) || capacity < 2 || capacity > MAX_MEETING_CAPACITY) {
        return response({ error: "Check the meeting title, room, password and capacity." }, 400);
      }
      const adminFreeMeeting = plan === "none" && await hasAdminFreeHostAccess(userId, authData.user.email);
      if (plan === "none" && !adminFreeMeeting) return response({ error: "Free meeting hosting is restricted to the designated Venus administrator." }, 403);
      if (adminFreeMeeting && (intentId || (body.billing as any)?.minutes != null || (body.billing as any)?.hours != null)) return response({ error: "Free administrator meetings do not use payment intents or paid durations." }, 400);
      if (!adminFreeMeeting && (!["prepaid", "metered"].includes(plan) || !intentId)) return response({ error: "A verified meeting payment plan is required." }, 402);
      if (plan === "prepaid" && (!Number.isInteger(minutes) || minutes! < 1 || minutes! > MAX_PREPAID_MINUTES)) {
        return response({ error: "Choose a valid prepaid meeting duration between 1 and 480 minutes." }, 400);
      }
      const passwordHash = await hashSecret(password);
      const hostKey = base64url(randomBytes(32));
      const hostHash = await hashSecret(hostKey);
      const args = {
        p_intent_id: adminFreeMeeting ? null : intentId, p_user_id: userId, p_title: title,
        p_room_id: roomId, p_password_salt: passwordHash.salt, p_password_hash: passwordHash.hash,
        p_host_key_salt: hostHash.salt, p_host_key_hash: hostHash.hash,
        p_capacity: capacity,
        p_atmosphere: ["morning", "golden", "night"].includes(String(body.atmosphere)) ? body.atmosphere : "golden",
        p_appearance: clean(body.appearance, 40) || "venus", p_branding: clean(body.branding, 60),
        p_lobby: Boolean(body.lobby), p_entry: body.entry === "together" ? "together" : "individual",
        p_in_person: Boolean(body.inPerson), p_plan: plan, p_hours: adminFreeMeeting ? null : hours,
      };
      let meeting: any = null;
      for (let attempt = 0; attempt < 8; attempt++) {
        const { data, error } = await admin.rpc("create_host_meeting", { ...args, p_code: generateCode() });
        if (!error) { meeting = data; break; }
        if (error.code === "23505" && attempt < 7) continue;
        if (String(error.message ?? "").includes("unpaid metered")) {
          return response({ error: "Pay the unpaid metered meeting invoice before hosting another metered meeting." }, 409);
        }
        if (String(error.message ?? "").includes("payment intent") || String(error.message ?? "").includes("Prepaid") || String(error.message ?? "").includes("Metered")) {
          return response({ error: "The payment intent is invalid, expired or already used. Please resume the existing payment instead of paying again." }, 409);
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
      if (existingParticipant?.state === "removed") {
        return response({ error: "The host removed you from this meeting. Ask the host to re-admit you before joining again." }, 403);
      }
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
          : target.billing_plan === "metered"
            ? new Date(Date.now() + MAX_METERED_MINUTES * 60000).toISOString()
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
          for (const person of waiting ?? []) {
            await broadcastLobby(target.id, person.id, "admitted", { participantId: person.id });
            await broadcast(target.id, "admitted", { participantId: person.id });
          }
        }
        await broadcast(target.id, "started", { startedAt, endsAt });
        await audit("ADMIN_START_MEETING", { code: target.code, started_at: startedAt, ends_at: endsAt });
        return response({ ok: true, startedAt, endsAt });
      }

      if (action === "admin-control") {
        if (target.status === "ended" || target.status === "expired") return response({ error: "This meeting has ended." }, 410);
        const kind = clean(body.kind, 32);
        const supported = ["admit", "reject", "remove", "readmit", "admitAll", "muteAll", "lowerHands", "inPerson"];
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
          for (const person of waiting ?? []) {
            await broadcastLobby(target.id, person.id, "admitted", { participantId: person.id });
            await broadcast(target.id, "admitted", { participantId: person.id });
          }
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
        if (kind === "readmit") {
          const { data: readmitted, error: readmitError } = await admin.rpc("readmit_host_meeting_participant", {
            p_meeting_id: target.id, p_participant_id: person.id,
          });
          if (readmitError) throw readmitError;
          await broadcastLobby(target.id, person.id, readmitted?.state === "admitted" ? "admitted" : "readmitted", { participantId: person.id });
          await audit("ADMIN_READMIT_MEETING_PARTICIPANT", { code: target.code, participant_id: person.id, display_name: person.display_name });
          return response({ ok: true, state: readmitted?.state ?? "waiting" });
        }
        if (person.state === "removed" || person.state === "left") return response({ ok: true, alreadyGone: true });
        if ((kind === "admit" || kind === "reject") && person.state !== "waiting") {
          return response({ error: "Only a participant waiting in the lobby can be admitted or rejected." }, 409);
        }
        const nextState = kind === "admit" ? "admitted" : "removed";
        if (nextState === "removed") {
          await broadcastLobby(target.id, person.id, kind === "reject" ? "rejected" : "removed", {
            participantId: person.id,
            message: kind === "reject" ? "A Venus administrator declined your request." : "A Venus administrator removed you from this meeting.",
          });
          await broadcast(target.id, kind === "reject" ? "rejected" : "removed", {
            participantId: person.id,
            message: kind === "reject" ? "A Venus administrator declined your request." : "A Venus administrator removed you from this meeting.",
          });
        }
        const { error: updateError } = await admin.from("host_meeting_participants").update({
          state: nextState, left_at: nextState === "removed" ? new Date().toISOString() : null,
        }).eq("id", person.id);
        if (updateError) throw updateError;
        if (nextState === "admitted") {
          await broadcastLobby(target.id, person.id, "admitted", { participantId: person.id });
          await broadcast(target.id, "admitted", { participantId: person.id });
        }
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
      const result = await endMeeting(meeting, "the Venus meeting timer");
      return response({ ok: true, expired: true, ...result });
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
      if (participant.state !== "admitted") {
        return response({
          participants: [publicParticipant(participant)],
          messages: [],
          meeting: publicMeeting(meeting),
        });
      }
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
        id: p.id, name: p.display_name, role: p.role, state: p.state, joinedAt: new Date(p.joined_at).getTime(),
        leftAt: p.left_at ? new Date(p.left_at).getTime() : null,
      })) });
    }

    if (action === "file-record") {
      if (participant.state !== "admitted") return response({ error: "Wait until the host admits you." }, 403);
      const storagePath = clean(body.storagePath, 220);
      const fileName = clean(body.fileName, 160);
      const mimeType = clean(body.mimeType, 80);
      const sizeBytes = Number(body.sizeBytes);
      if (!storagePath.startsWith(meeting.id + "/") || !fileName || !["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif", "video/mp4", "video/webm", "video/quicktime"].includes(mimeType) || !Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > 52428800) {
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
      if (participant.state !== "admitted") return response({ error: "Wait until the host admits you." }, 403);
      const fileId = clean(body.fileId, 64);
      const { data: file, error } = await admin.from("host_meeting_files").select("storage_path,mime_type")
        .eq("id", fileId).eq("meeting_id", meeting.id).maybeSingle();
      if (error) throw error;
      if (!file) return response({ error: "File not available." }, 404);
      const { data: signed, error: signedError } = await admin.storage.from("host-meeting-files").createSignedUrl(file.storage_path, SIGNED_FILE_URL_SECONDS);
      if (signedError) throw signedError;
      return response({ url: signed.signedUrl, mimeType: file.mime_type, expiresIn: SIGNED_FILE_URL_SECONDS });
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
        const endsAt = meeting.billing_plan === "prepaid" && meeting.billing_hours
          ? new Date(new Date(startedAt).getTime() + meeting.billing_hours * 3600000).toISOString()
          : meeting.billing_plan === "metered"
            ? new Date(new Date(startedAt).getTime() + MAX_METERED_MINUTES * 60000).toISOString()
            : null;
        const { error } = await admin.from("host_meetings").update({ status: "active", started_at: startedAt, ends_at: endsAt, updated_at: new Date().toISOString() }).eq("id", meeting.id);
        if (error) throw error;
        if (meeting.entry === "together") {
          const { data: waiting, error: waitingError } = await admin.from("host_meeting_participants").select("id").eq("meeting_id", meeting.id).eq("state", "waiting");
          if (waitingError) throw waitingError;
          const { error: admitError } = await admin.from("host_meeting_participants").update({ state: "admitted" }).eq("meeting_id", meeting.id).eq("state", "waiting");
          if (admitError) throw admitError;
          for (const target of waiting ?? []) {
            await broadcastLobby(meeting.id, target.id, "admitted", { participantId: target.id });
            await broadcast(meeting.id, "admitted", { participantId: target.id });
          }
        }
        await notifyWaiting(meeting.id, "started", { startedAt, endsAt });
        await broadcast(meeting.id, "started", { startedAt, endsAt });
        return response({ ok: true });
      }
      if (kind === "end") return response({ ok: true, ...(await endMeeting(meeting, participant.display_name, body.phone)) });
      const targetId = clean(body.participantId, 64);
      if (["admit", "reject", "remove", "readmit", "muteAll", "lowerHands", "inPerson", "admitAll"].includes(kind)) {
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
          for (const target of waiting ?? []) {
            await broadcastLobby(meeting.id, target.id, "admitted", { participantId: target.id });
            await broadcast(meeting.id, "admitted", { participantId: target.id });
          }
          return response({ ok: true });
        }
        if (kind === "muteAll" || kind === "lowerHands") {
          await broadcast(meeting.id, kind, {});
          return response({ ok: true });
        }
        const { data: target, error } = await admin.from("host_meeting_participants").select("*").eq("id", targetId).eq("meeting_id", meeting.id).maybeSingle();
        if (error) throw error;
        if (!target) return response({ error: "Participant not found." }, 404);
        if (kind === "readmit") {
          const { data: readmitted, error: readmitError } = await admin.rpc("readmit_host_meeting_participant", {
            p_meeting_id: meeting.id, p_participant_id: target.id,
          });
          if (readmitError) return response({ error: clean(readmitError.message, 200) || "That participant could not be re-admitted." }, 409);
          const nextState = readmitted?.state === "admitted" ? "admitted" : "waiting";
          await broadcastLobby(meeting.id, target.id, nextState === "admitted" ? "admitted" : "readmitted", { participantId: target.id });
          if (nextState === "admitted") await broadcast(meeting.id, "admitted", { participantId: target.id });
          return response({ ok: true, state: nextState });
        }
        const state = kind === "admit" ? "admitted" : kind === "reject" ? "removed" : "removed";
        if (state === "removed") {
          // Deliver the final removal event before RLS revokes the attendee's
          // read access to the events topic.
          await broadcastLobby(meeting.id, target.id, kind === "reject" ? "rejected" : "removed", {
            participantId: target.id,
            message: kind === "reject" ? "The host declined your request." : "The host removed you from this meeting.",
          });
          await broadcast(meeting.id, kind === "reject" ? "rejected" : "removed", {
            participantId: target.id,
            message: kind === "reject" ? "The host declined your request." : "The host removed you from this meeting.",
          });
        }
        const { error: updateError } = await admin.from("host_meeting_participants").update({ state, left_at: state === "removed" ? new Date().toISOString() : null }).eq("id", target.id);
        if (updateError) throw updateError;
        if (state === "admitted") {
          await broadcastLobby(meeting.id, target.id, "admitted", { participantId: target.id });
          await broadcast(meeting.id, "admitted", { participantId: target.id });
        }
        return response({ ok: true });
      }
      return response({ error: "Unknown host action." }, 400);
    }

    return response({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error("[host-meeting]", error);
    const err = error as Error & { status?: number; issues?: string[] };
    const status = Number.isInteger(err.status) && Number(err.status) >= 400 && Number(err.status) < 600 ? Number(err.status) : 500;
    return response({ error: clean(err.message, 240) || "Meeting service error.", ...(err.issues?.length ? { providerIssues: { mpesa: err.issues } } : {}) }, status);
  }
});

import { randomBytes } from "node:crypto";

/**
 * Meeting billing rules and payment intents.
 *
 * Prices: USD 5 per hour of meeting.
 *   - prepaid: the host chooses a whole number of hours (1–8) and pays $5 × hours up front.
 *     The prepaid window starts when the host starts the meeting.
 *   - metered: pay as you go. Nothing is charged up front; the host's timer counts the time used.
 *
 * Payment modes (PAYMENTS_MODE):
 *   - "disabled" (default): no provider is connected. Intents return HTTP 402, so no paid meeting can be created.
 *   - "mock" (development only): intents are marked paid with provider "mock". No money moves.
 *   - anything else is reserved for the real provider, which is not implemented here.
 *
 * Real money movement, webhooks and persistence of charges belong to the backend integration still to come.
 */

export const USD_PER_HOUR = 5;
export const MAX_PREPAID_HOURS = 8;
export const INTENT_TTL_MS = 60 * 60 * 1000;
export const PAYMENTS_UNAVAILABLE = "Payments are not connected yet";

const PLANS = ["prepaid", "metered"];

export function validateIntent(input) {
  const plan = input?.plan;
  if (!PLANS.includes(plan)) return { error: "Choose a plan: prepaid duration or pay as you go." };
  if (plan === "prepaid") {
    const hours = Number(input?.hours);
    if (!Number.isInteger(hours) || hours < 1 || hours > MAX_PREPAID_HOURS) {
      return { error: `Prepaid meetings last 1 to ${MAX_PREPAID_HOURS} whole hours.` };
    }
    return { value: { plan, hours, amountUsd: hours * USD_PER_HOUR } };
  }
  return { value: { plan, hours: null, amountUsd: 0 } };
}

/**
 * Payments store intents and meeting billing. `store` is the shared JSON store and `now` is injectable for tests.
 */
export function createPayments({ store, mode = "disabled", now = () => Date.now() }) {
  const intents = () => (store.data.payments ??= {});

  function purge() {
    const cutoff = now() - INTENT_TTL_MS * 24;
    for (const [id, i] of Object.entries(intents())) if (i.createdAt < cutoff) delete intents()[id];
  }

  /** Creates a payment intent for a plan. Returns { status, intent } or { status, error }. */
  function createIntent(input) {
    if (mode === "disabled") return { status: 402, error: PAYMENTS_UNAVAILABLE };
    const v = validateIntent(input);
    if (v.error) return { status: 400, error: v.error };
    purge();
    const id = `pi_${randomBytes(12).toString("base64url")}`;
    const isMock = mode === "mock";
    const intent = {
      intentId: id,
      plan: v.value.plan,
      hours: v.value.hours,
      amountUsd: v.value.amountUsd,
      // Mock mode records the intent as paid immediately, labelled as test mode in the UI.
      status: isMock ? "paid" : "requires_payment",
      provider: isMock ? "mock" : "none",
      createdAt: now(),
      expiresAt: now() + INTENT_TTL_MS,
      usedBy: null,
    };
    intents()[id] = intent;
    store.save();
    return { status: 200, intent: publicIntent(intent) };
  }

  function publicIntent(i) {
    return { intentId: i.intentId, plan: i.plan, hours: i.hours, amountUsd: i.amountUsd, status: i.status, provider: i.provider, clientSecret: undefined };
  }

  /**
   * Checks a billing block sent with a new meeting and marks its intent as used.
   * Returns { status: 200, billing } or { status, error }.
   */
  function consume(billing, meetingCode) {
    if (mode === "disabled") return { status: 402, error: PAYMENTS_UNAVAILABLE };
    const v = validateIntent(billing);
    if (v.error) return { status: 400, error: v.error };
    const intent = intents()[billing.intentId];
    if (!intent) return { status: 402, error: "Payment was not found. Please pay again." };
    if (intent.status !== "paid") return { status: 402, error: PAYMENTS_UNAVAILABLE };
    if (intent.usedBy) return { status: 409, error: "This payment has already been used for a meeting." };
    if (intent.expiresAt < now()) return { status: 402, error: "The payment has expired. Please pay again." };
    if (intent.plan !== v.value.plan || intent.hours !== v.value.hours) {
      return { status: 400, error: "The payment does not match the chosen plan." };
    }
    intent.usedBy = meetingCode;
    store.save();
    return { status: 200, billing: { plan: intent.plan, hours: intent.hours, amountUsd: intent.amountUsd, intentId: intent.intentId, endsAt: null } };
  }

  return { mode, createIntent, consume, unavailableMessage: () => PAYMENTS_UNAVAILABLE, publicConfig: () => ({ mode, usdPerHour: USD_PER_HOUR, maxPrepaidHours: MAX_PREPAID_HOURS }) };
}

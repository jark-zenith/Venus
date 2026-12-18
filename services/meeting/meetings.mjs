import { randomBytes, scryptSync, timingSafeEqual, createHmac, randomInt } from "node:crypto";
import { PAYMENTS_UNAVAILABLE } from "./billing.mjs";

const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz"; // no i, l, o
export const ROOM_IDS_PATTERN = /^[a-z0-9-]{2,48}$/;
const ATMOSPHERES = ["morning", "golden", "night"];

export function generateCode() {
  const part = (n) => Array.from({ length: n }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
  return `${part(3)}-${part(4)}-${part(3)}`;
}
export const isCode = (s) => typeof s === "string" && /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(s);

export function hashSecret(value) {
  const salt = randomBytes(16);
  const hash = scryptSync(String(value), salt, 32);
  return `s1$${salt.toString("hex")}$${hash.toString("hex")}`;
}
export function verifySecret(value, stored) {
  if (typeof value !== "string" || typeof stored !== "string") return false;
  const [, saltHex, hashHex] = stored.split("$");
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(value, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(expected, actual);
}

const b64u = (buf) => Buffer.from(buf).toString("base64url");
export function signToken(payload, secret) {
  const body = b64u(JSON.stringify(payload));
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}
export function verifyToken(token, secret) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const [body, sig = ""] = token.split(".");
  const expected = createHmac("sha256", secret).update(body).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch { return null; }
}

const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);

/** Validates host input. Returns { value } or { error }. */
export function validateCreate(input) {
  const title = clean(input?.title, 120);
  if (title.length < 2) return { error: "Please give the meeting a title (at least 2 characters)." };
  const roomId = String(input?.roomId ?? "");
  if (!ROOM_IDS_PATTERN.test(roomId)) return { error: "Please choose a meeting room." };
  const password = String(input?.password ?? "");
  if (password.length < 6 || password.length > 64) return { error: "The meeting password must be 6–64 characters." };
  const capacity = Math.round(Number(input?.capacity ?? 8));
  if (!Number.isFinite(capacity) || capacity < 2 || capacity > 200) return { error: "Capacity must be between 2 and 200." };
  const atmosphere = ATMOSPHERES.includes(input?.atmosphere) ? input.atmosphere : "golden";
  const entry = input?.entry === "together" ? "together" : "individual";
  return {
    value: {
      title, roomId, password, capacity, atmosphere, entry,
      lobby: Boolean(input?.lobby),
      inPerson: Boolean(input?.inPerson),
      appearance: clean(input?.appearance, 40) || "venus",
      branding: clean(input?.branding, 60),
    },
  };
}

export function createMeetingService({ store, secret, publicUrl, ttlDays = 30, now = () => Date.now(), payments = null, billingRequired = false }) {
  const meetings = store.data.meetings;

  function purge() {
    const cutoff = now() - ttlDays * 86400000;
    let changed = false;
    for (const [code, m] of Object.entries(meetings)) if (m.createdAt < cutoff || (m.endedAt && m.endedAt < cutoff)) { delete meetings[code]; changed = true; }
    if (changed) store.save();
  }

  function create(input) {
    purge();
    const v = validateCreate(input);
    if (v.error) return { status: 400, error: v.error };
    let code;
    do code = generateCode(); while (meetings[code]);
    let billing = { plan: "none", hours: null, amountUsd: 0, intentId: null, endsAt: null };
    if (input?.billing && payments) {
      const paid = payments.consume(input.billing, code);
      if (paid.error) return { status: paid.status, error: paid.error };
      billing = paid.billing;
    } else if (billingRequired) {
      const paymentsOn = Boolean(payments) && payments.mode !== "disabled";
      return { status: 402, error: paymentsOn ? "Choose a plan and pay before creating a meeting." : PAYMENTS_UNAVAILABLE };
    }
    const hostKey = b64u(randomBytes(24));
    const { password, ...settings } = v.value;
    meetings[code] = {
      code, ...settings,
      passwordHash: hashSecret(password),
      hostKeyHash: hashSecret(hostKey),
      billing,
      createdAt: now(), startedAt: null, endedAt: null,
    };
    store.save();
    return { meeting: publicView(meetings[code]), hostKey, url: `${publicUrl}/meeting/${code}` };
  }

  function get(code) { return isCode(code) ? meetings[code] ?? null : null; }

  /** What anyone holding the link may see (no secrets). */
  function publicView(m) {
    const b = m.billing ?? { plan: "none", hours: null, amountUsd: 0, endsAt: null };
    return { code: m.code, title: m.title, roomId: m.roomId, atmosphere: m.atmosphere, appearance: m.appearance, branding: m.branding,
      capacity: m.capacity, lobby: m.lobby, entry: m.entry, inPerson: m.inPerson, createdAt: m.createdAt, startedAt: m.startedAt, endedAt: m.endedAt,
      billing: { plan: b.plan, hours: b.hours, amountUsd: b.amountUsd, endsAt: b.endsAt ?? null } };
  }

  /** A prepaid window ends at a fixed time once the meeting has started. */
  const prepaidOver = (m) => Boolean(m.billing?.endsAt && now() > m.billing.endsAt);

  /** Exchanges a password (guest) or host key (host) for a short-lived signed access token. */
  function access(code, { password, hostKey }) {
    const m = get(code);
    if (!m) return { status: 404, error: "That meeting could not be found. Check the link or code." };
    if (m.endedAt) return { status: 410, error: "This meeting has ended." };
    if (prepaidOver(m)) return { status: 410, error: "The prepaid time for this meeting has ended." };
    let role = null;
    if (hostKey) role = verifySecret(String(hostKey), m.hostKeyHash) ? "host" : null;
    else if (password) role = verifySecret(String(password), m.passwordHash) ? "guest" : null;
    if (!role) return { status: 401, error: hostKey ? "That host key is not correct." : "That password is not correct." };
    const token = signToken({ c: code, r: role, exp: now() + 12 * 3600000, n: b64u(randomBytes(6)) }, secret);
    return { status: 200, token, role, meeting: publicView(m) };
  }

  function verify(token) {
    const p = verifyToken(token, secret);
    if (!p) return null;
    const m = get(p.c);
    if (!m || m.endedAt || prepaidOver(m)) return null;
    return { meeting: m, role: p.r };
  }

  function markStarted(code) {
    const m = get(code);
    if (m && !m.startedAt) {
      m.startedAt = now();
      if (m.billing?.plan === "prepaid") m.billing.endsAt = m.startedAt + m.billing.hours * 3600000;
      store.save();
    }
  }
  function end(code) { const m = get(code); if (m) { m.endedAt = now(); store.save(); } }

  return { create, get, publicView, access, verify, markStarted, end, purge };
}

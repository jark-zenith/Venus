import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStore } from "./store.mjs";
import { createMeetingService } from "./meetings.mjs";
import { createPayments, validateIntent, PAYMENTS_UNAVAILABLE } from "./billing.mjs";
import { createApp } from "./index.mjs";

const SECRET = "x".repeat(40);
const base = { title: "Budget review", roomId: "executive-boardroom", password: "Kx7-pR2m", capacity: 8 };

function harness(mode, { required = true, clock = { t: 1_000_000 } } = {}) {
  const store = createStore(null);
  const now = () => clock.t;
  const payments = createPayments({ store, mode, now });
  const svc = createMeetingService({ store, secret: SECRET, publicUrl: "http://x", payments, billingRequired: required, now });
  return { store, svc, payments, clock };
}

test("intent validation: prepaid is 1–8 whole hours at $5 an hour; metered has no upfront amount", () => {
  assert.deepEqual(validateIntent({ plan: "prepaid", hours: 3 }).value, { plan: "prepaid", hours: 3, amountUsd: 15 });
  assert.match(validateIntent({ plan: "prepaid", hours: 0 }).error, /1 to 8/);
  assert.match(validateIntent({ plan: "prepaid", hours: 9 }).error, /1 to 8/);
  assert.match(validateIntent({ plan: "prepaid", hours: 2.5 }).error, /1 to 8/);
  assert.deepEqual(validateIntent({ plan: "metered" }).value, { plan: "metered", hours: null, amountUsd: 0 });
  assert.match(validateIntent({ plan: "free" }).error, /Choose a plan/);
});

test("disabled mode: no intent can be created and the message is honest", () => {
  const { payments } = harness("disabled");
  const out = payments.createIntent({ plan: "prepaid", hours: 1 });
  assert.equal(out.status, 402);
  assert.equal(out.error, PAYMENTS_UNAVAILABLE);
});

test("mock mode: intents are paid with provider mock, and bad input is refused", () => {
  const { payments } = harness("mock");
  const out = payments.createIntent({ plan: "prepaid", hours: 2 });
  assert.equal(out.status, 200);
  assert.equal(out.intent.status, "paid");
  assert.equal(out.intent.provider, "mock");
  assert.equal(out.intent.amountUsd, 10);
  assert.equal(payments.createIntent({ plan: "prepaid", hours: 99 }).status, 400);
});

test("a meeting with a paid prepaid intent stores the plan; the intent cannot be reused", () => {
  const { svc, payments } = harness("mock");
  const intent = payments.createIntent({ plan: "prepaid", hours: 2 }).intent;
  const out = svc.create({ ...base, billing: { plan: "prepaid", hours: 2, intentId: intent.intentId } });
  assert.equal(out.error, undefined);
  assert.deepEqual(out.meeting.billing, { plan: "prepaid", hours: 2, amountUsd: 10, endsAt: null });
  const again = svc.create({ ...base, billing: { plan: "prepaid", hours: 2, intentId: intent.intentId } });
  assert.equal(again.status, 409);
});

test("a billing block must match its intent's plan and hours", () => {
  const { svc, payments } = harness("mock");
  const intent = payments.createIntent({ plan: "prepaid", hours: 2 }).intent;
  const out = svc.create({ ...base, billing: { plan: "prepaid", hours: 3, intentId: intent.intentId } });
  assert.equal(out.status, 400);
  assert.match(out.error, /does not match/);
});

test("prepaid meetings with no paid intent are refused with 402 when payments are disabled", () => {
  const { svc } = harness("disabled");
  const out = svc.create({ ...base, billing: { plan: "prepaid", hours: 1, intentId: "pi_missing" } });
  assert.equal(out.status, 402);
  assert.equal(out.error, PAYMENTS_UNAVAILABLE);
});

test("billing is required for new meetings unless explicitly switched off", () => {
  const disabled = harness("disabled");
  assert.equal(disabled.svc.create(base).status, 402);
  const mock = harness("mock");
  const refused = mock.svc.create(base);
  assert.equal(refused.status, 402);
  assert.match(refused.error, /Choose a plan/);
  const open = harness("disabled", { required: false });
  assert.equal(open.svc.create(base).meeting.billing.plan, "none");
});

test("prepaid window starts at the host's start and ends the access after the hours run out", () => {
  const { svc, payments, clock } = harness("mock");
  const intent = payments.createIntent({ plan: "prepaid", hours: 1 }).intent;
  const { meeting, hostKey } = svc.create({ ...base, billing: { plan: "prepaid", hours: 1, intentId: intent.intentId } });
  assert.equal(svc.publicView(svc.get(meeting.code)).billing.endsAt, null);
  svc.markStarted(meeting.code);
  const started = svc.get(meeting.code).startedAt;
  assert.equal(svc.publicView(svc.get(meeting.code)).billing.endsAt, started + 3600000);
  assert.equal(svc.access(meeting.code, { hostKey }).status, 200);
  clock.t = started + 3600000 + 1;
  assert.equal(svc.access(meeting.code, { hostKey }).status, 410);
  assert.equal(svc.verify(svc.access(meeting.code, { hostKey }).token), null);
});

test("metered meetings have no end time and nothing is charged up front", () => {
  const { svc, payments } = harness("mock");
  const intent = payments.createIntent({ plan: "metered" }).intent;
  assert.equal(intent.amountUsd, 0);
  const out = svc.create({ ...base, billing: { plan: "metered", intentId: intent.intentId } });
  assert.equal(out.meeting.billing.plan, "metered");
  svc.markStarted(out.meeting.code);
  assert.equal(svc.publicView(svc.get(out.meeting.code)).billing.endsAt, null);
});

test("HTTP: intents and meeting creation follow the payment mode", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "venushq-billing-"));
  const { server } = createApp({ dataDir, secret: SECRET, persist: false, publicUrl: "http://localhost:5173", paymentsMode: "disabled" });
  await new Promise((ok) => server.listen(0, ok));
  const port = server.address().port;
  const post = (path, body) => fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  try {
    const config = await (await fetch(`http://127.0.0.1:${port}/api/config`)).json();
    assert.equal(config.payments.mode, "disabled");
    assert.equal(config.payments.usdPerHour, 5);
    const refused = await post("/api/payments/intents", { plan: "prepaid", hours: 2 });
    assert.equal(refused.status, 402);
    assert.equal(refused.body.error, PAYMENTS_UNAVAILABLE);
    const noPay = await post("/api/meetings", base);
    assert.equal(noPay.status, 402);
  } finally {
    server.close();
  }

  const mockDir = mkdtempSync(join(tmpdir(), "venushq-billing-"));
  const mock = createApp({ dataDir: mockDir, secret: SECRET, persist: false, publicUrl: "http://localhost:5173", paymentsMode: "mock" });
  await new Promise((ok) => mock.server.listen(0, ok));
  const mport = mock.server.address().port;
  const mpost = (path, body) => fetch(`http://127.0.0.1:${mport}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  try {
    const intent = await mpost("/api/payments/intents", { plan: "prepaid", hours: 4 });
    assert.equal(intent.status, 200);
    assert.equal(intent.body.status, "paid");
    assert.equal(intent.body.amountUsd, 20);
    const created = await mpost("/api/meetings", { ...base, billing: { plan: "prepaid", hours: 4, intentId: intent.body.intentId } });
    assert.equal(created.status, 201);
    assert.equal(created.body.meeting.billing.plan, "prepaid");
    assert.equal(created.body.meeting.billing.hours, 4);
  } finally {
    mock.server.close();
  }
});

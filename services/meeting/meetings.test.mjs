import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";
import { createStore } from "./store.mjs";
import { createMeetingService, validateCreate, isCode, signToken, verifyToken } from "./meetings.mjs";
import { createApp } from "./index.mjs";
import { sanitizeAvatar } from "./realtime.mjs";

const SECRET = "x".repeat(40);
const base = { title: "Quarterly review", roomId: "executive-boardroom", password: "Kx7-pR2m", capacity: 8 };

test("validation rejects bad input", () => {
  assert.match(validateCreate({ ...base, title: "" }).error, /title/);
  assert.match(validateCreate({ ...base, password: "123" }).error, /password/);
  assert.match(validateCreate({ ...base, roomId: "../x" }).error, /room/);
  assert.match(validateCreate({ ...base, capacity: 1 }).error, /Capacity/);
  assert.match(validateCreate({ ...base, capacity: 9 }).error, /Capacity/);
  assert.match(validateCreate({ ...base, capacity: 14 }).error, /Capacity/);
  assert.equal(validateCreate(base).value.atmosphere, "golden");
});

test("create → access with password and host key; secrets never exposed", () => {
  const svc = createMeetingService({ store: createStore(null), secret: SECRET, publicUrl: "https://venushq.com" });
  const out = svc.create(base);
  assert.ok(isCode(out.meeting.code));
  assert.equal(out.url, `https://venushq.com/meeting/${out.meeting.code}`);
  assert.ok(out.hostKey.length >= 30);
  const view = JSON.stringify(svc.publicView(svc.get(out.meeting.code)));
  assert.ok(!view.includes("Hash") && !view.includes(base.password));

  assert.equal(svc.access(out.meeting.code, { password: "wrong-pass" }).status, 401);
  assert.equal(svc.access("aaa-aaaa-aaa", { password: base.password }).status, 404);
  const guest = svc.access(out.meeting.code, { password: base.password });
  assert.equal(guest.role, "guest");
  assert.equal(svc.verify(guest.token).role, "guest");
  const host = svc.access(out.meeting.code, { hostKey: out.hostKey });
  assert.equal(host.role, "host");
  // The meeting password must not grant host rights.
  assert.equal(svc.access(out.meeting.code, { hostKey: base.password }).status, 401);
  svc.end(out.meeting.code);
  assert.equal(svc.verify(guest.token), null);
  assert.equal(svc.access(out.meeting.code, { password: base.password }).status, 410);
});

test("tokens are tamper-proof and expire", () => {
  const t = signToken({ c: "abc-defg-hjk", r: "guest", exp: Date.now() + 1000 }, SECRET);
  assert.ok(verifyToken(t, SECRET));
  const [body, sig] = t.split(".");
  const forged = Buffer.from(JSON.stringify({ c: "abc-defg-hjk", r: "host", exp: Date.now() + 1000 })).toString("base64url");
  assert.equal(verifyToken(`${forged}.${sig}`, SECRET), null);
  assert.equal(verifyToken(t, "y".repeat(40)), null);
  assert.equal(verifyToken(signToken({ exp: Date.now() - 1 }, SECRET), SECRET), null);
  assert.ok(body);
});

function client(port, token) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
  const inbox = [];
  const waiters = [];
  ws.on("message", (b) => { const m = JSON.parse(b); inbox.push(m); for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.ok(m); } });
  const next = (pred) => { const hit = inbox.find(pred); if (hit) { inbox.splice(inbox.indexOf(hit), 1); return Promise.resolve(hit); } return new Promise((ok, fail) => { waiters.push({ pred: (m) => { if (pred(m)) { inbox.splice(inbox.indexOf(m), 1); return true; } return false; }, ok }); setTimeout(() => fail(new Error("timeout waiting")), 3000); }); };
  return { ws, next, send: (m) => ws.send(JSON.stringify(m)), open: new Promise((ok, fail) => { ws.on("open", ok); ws.on("error", fail); }) };
}

test("personas: a chosen character is kept, and anything invalid falls back to the persona's default", () => {
  const chosen = { persona: "female", face: "round", build: "broad", skin: "#a86b3c", hair: "#2b1d14", hairStyle: "ponytail", outer: "hoodie", outerColor: "#e0218a", top: "tee", outfit: "#6a2fd0", accent: "#e0263a", bottoms: "jeans", bottomColor: "#3d5f8f", shoes: "hightop", shoeColor: "#f08ab8", glasses: true, cap: true, watch: false, earrings: false, bag: true };
  assert.deepEqual(sanitizeAvatar(chosen), chosen);
  const male = sanitizeAvatar(undefined);
  assert.equal(male.persona, "male"); assert.equal(male.hairStyle, "afro"); assert.equal(male.outer, "jacket"); assert.equal(male.shoes, "hightop");
  const female = sanitizeAvatar({ persona: "female", skin: "red", hairStyle: "mohawk", outer: 7, glasses: "yes", extra: "<script>" });
  assert.equal(female.hairStyle, "braids"); assert.equal(female.top, "crop"); assert.equal(female.skin, "#5a3825"); assert.equal(female.glasses, false); assert.equal(female.earrings, true);
  assert.equal("extra" in female, false);
  // a client from before personas (only the old fields) still gets a complete character
  assert.equal(Object.keys(sanitizeAvatar({ skin: "#5a3a22", attire: "suit", hairStyle: "short" })).length, Object.keys(chosen).length);
});

test("end-to-end: HTTP API, lobby, admission, chat, permissions, attendance, end", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "venushq-"));
  // Legacy flow without billing; billing rules are covered in billing.test.mjs.
  const { server } = createApp({ dataDir, secret: SECRET, persist: false, publicUrl: "http://localhost:5173", paymentsRequired: false });
  await new Promise((ok) => server.listen(0, ok));
  const port = server.address().port;
  const api = (path, body) => fetch(`http://127.0.0.1:${port}${path}`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}).then(async (r) => ({ status: r.status, body: await r.json() }));
  try {
    const created = await api("/api/meetings", { ...base, lobby: true });
    assert.equal(created.status, 201);
    const { code } = created.body.meeting;
    assert.equal((await api(`/api/meetings/${code}`)).body.meeting.title, base.title);
    assert.equal((await api(`/api/meetings/${code}/access`, { password: "nope-nope" })).status, 401);
    const hostTok = (await api(`/api/meetings/${code}/access`, { hostKey: created.body.hostKey })).body.token;
    const guestTok = (await api(`/api/meetings/${code}/access`, { password: base.password })).body.token;

    const host = client(port, hostTok); await host.open;
    host.send({ t: "hello", name: "Amina", clientId: "h1", avatar: { skin: "#5a3a22", persona: "female", outer: "hoodie" } });
    const hw = await host.next((m) => m.t === "welcome");
    assert.equal(hw.you.role, "host"); assert.equal(hw.you.seat, 0);
    assert.equal(hw.you.avatar.persona, "female"); assert.equal(hw.you.avatar.outer, "hoodie"); assert.equal(hw.you.avatar.skin, "#5a3a22");

    const guest = client(port, guestTok); await guest.open;
    guest.send({ t: "hello", name: "Brian", clientId: "g1" });
    assert.equal((await guest.next((m) => m.t === "lobby")).status, "waiting");
    const waiting = await host.next((m) => m.t === "waiting" && m.waiting.length === 1);
    // Guests cannot use host controls.
    guest.send({ t: "admitAll" });
    host.send({ t: "admit", id: waiting.waiting[0].id });
    const gw = await guest.next((m) => m.t === "welcome");
    assert.equal(gw.you.role, "guest");
    assert.equal(gw.participants.length, 1);
    await host.next((m) => m.t === "joined" && m.p.name === "Brian");

    guest.send({ t: "chat", text: "Habari!" });
    assert.equal((await host.next((m) => m.t === "chat")).entry.text, "Habari!");
    guest.send({ t: "end" });
    assert.match((await guest.next((m) => m.t === "error")).message, /host/);

    host.send({ t: "signal", to: gw.you.id, data: { description: { type: "offer", sdp: "v=0" } } });
    assert.equal((await guest.next((m) => m.t === "signal")).from, hw.you.id);

    host.send({ t: "attendance" });
    const att = await host.next((m) => m.t === "attendance");
    assert.deepEqual(att.records.map((r) => r.name).sort(), ["Amina", "Brian"]);

    host.send({ t: "end" });
    await guest.next((m) => m.t === "ended");
    assert.equal((await api(`/api/meetings/${code}/access`, { password: base.password })).status, 410);
  } finally {
    server.close();
  }
});

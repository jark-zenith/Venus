import { randomBytes } from "node:crypto";

const REACTIONS = ["👍", "👏", "😂", "❤️", "🎉", "🤔", "🙌", "✅"];
const GRACE_MS = 30000;
const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const id = () => randomBytes(6).toString("base64url");

/** Persona fields accepted from clients. Keep in step with `normalizeAvatar` in src/features/hostmeeting/lib/prefs.ts. */
export function sanitizeAvatar(a) {
  const hex = (v, d) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
  const pick = (v, list, d) => (list.includes(v) ? v : d);
  const flag = (v, d) => (typeof v === "boolean" ? v : d);
  const persona = a?.persona === "female" ? "female" : "male";
  const f = persona === "female";
  return {
    persona,
    face: pick(a?.face, ["oval", "round", "angular"], "oval"),
    build: pick(a?.build, ["slim", "regular", "broad"], f ? "slim" : "regular"),
    skin: hex(a?.skin, f ? "#5a3825" : "#4a2c1e"), hair: hex(a?.hair, "#141414"),
    hairStyle: pick(a?.hairStyle, ["afro", "short", "fade", "bun", "long", "braids", "ponytail", "bald"], f ? "braids" : "afro"),
    outer: pick(a?.outer, ["none", "jacket", "hoodie"], f ? "none" : "jacket"), outerColor: hex(a?.outerColor, "#15171c"),
    top: pick(a?.top, ["tee", "crop", "polo"], f ? "crop" : "tee"), outfit: hex(a?.outfit, "#111215"), accent: hex(a?.accent, "#1f6fff"),
    bottoms: pick(a?.bottoms, ["cargo", "jeans", "joggers"], "cargo"), bottomColor: hex(a?.bottomColor, "#17181c"),
    shoes: pick(a?.shoes, ["hightop", "sneaker"], f ? "sneaker" : "hightop"), shoeColor: hex(a?.shoeColor, f ? "#f4f4f2" : "#1f4fd8"),
    glasses: flag(a?.glasses, false), cap: flag(a?.cap, false), watch: flag(a?.watch, true), earrings: flag(a?.earrings, f), bag: flag(a?.bag, false),
  };
}

/**
 * Meeting hub: lobby, presence, chat, WebRTC signalling relay, hands, reactions,
 * presentations, host controls and attendance. One instance serves all meetings.
 */
export function createRealtime({ meetings, store, now = () => Date.now() }) {
  const rooms = new Map();

  function room(code) {
    let r = rooms.get(code);
    if (!r) {
      const m = meetings.get(code);
      r = { code, participants: new Map(), started: Boolean(m?.startedAt), presentation: null, inPerson: Boolean(m?.inPerson), chat: [], timers: new Map() };
      rooms.set(code, r);
    }
    return r;
  }
  const attendance = (code) => (store.data.attendance[code] ??= []);

  const send = (p, msg) => { if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(msg)); };
  const inRoom = (r) => [...r.participants.values()].filter((p) => p.status === "in");
  const hosts = (r) => [...r.participants.values()].filter((p) => p.role === "host" && p.status === "in");
  const pub = (p) => ({ id: p.id, name: p.name, avatar: p.avatar, role: p.role, seat: p.seat, mic: p.mic, cam: p.cam, screen: p.screen, hand: p.hand, streams: p.streams, connected: Boolean(p.ws), joinedAt: p.joinedAt });
  const waitingList = (r) => [...r.participants.values()].filter((p) => p.status === "waiting").map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, since: p.waitingSince }));
  const broadcast = (r, msg, except) => { for (const p of inRoom(r)) if (p !== except) send(p, msg); };
  const notifyHosts = (r) => { const w = waitingList(r); for (const h of hosts(r)) send(h, { t: "waiting", waiting: w }); };

  function freeSeat(r, role) {
    const used = new Set(inRoom(r).map((p) => p.seat));
    if (role === "host" && !used.has(0)) return 0;
    let s = 1; while (used.has(s)) s++;
    return s;
  }

  function admit(r, p) {
    const m = meetings.get(r.code);
    if (p.role !== "host" && inRoom(r).length >= m.capacity) {
      p.status = "full";
      send(p, { t: "lobby", status: "full", message: "This meeting room is at capacity." });
      return;
    }
    p.status = "in";
    p.seat = freeSeat(r, p.role);
    p.joinedAt = now();
    p.record = { name: p.name, role: p.role, joinedAt: p.joinedAt, leftAt: null };
    attendance(r.code).push(p.record);
    store.save();
    send(p, { t: "welcome", you: pub(p), started: r.started, participants: inRoom(r).filter((x) => x !== p).map(pub), presentation: r.presentation, inPerson: r.inPerson, chat: r.chat.slice(-100), meeting: meetings.publicView(m) });
    if (p.role === "host") send(p, { t: "waiting", waiting: waitingList(r) });
    broadcast(r, { t: "joined", p: pub(p) }, p);
  }

  function leave(r, p, reason = "left") {
    if (p.record && !p.record.leftAt) { p.record.leftAt = now(); store.save(); }
    const wasIn = p.status === "in";
    r.participants.delete(p.id);
    if (wasIn) {
      broadcast(r, { t: "left", id: p.id, reason });
      if (r.presentation?.by === p.id) { r.presentation = null; broadcast(r, { t: "presentation", presentation: null }); }
    }
    notifyHosts(r);
    if (r.participants.size === 0) setTimeout(() => { if (rooms.get(r.code) === r && r.participants.size === 0) rooms.delete(r.code); }, 60000);
  }

  function decideEntry(r, p) {
    const m = meetings.get(r.code);
    if (p.role === "host") { admit(r, p); return; }
    if (m.lobby || (m.entry === "together" && !r.started)) {
      p.status = "waiting"; p.waitingSince = now();
      send(p, { t: "lobby", status: "waiting", lobby: m.lobby, together: m.entry === "together", started: r.started, hostPresent: hosts(r).length > 0 });
      notifyHosts(r);
    } else admit(r, p);
  }

  const hostOnly = new Set(["admit", "reject", "admitAll", "start", "end", "muteAll", "lowerHands", "inPerson", "remove", "attendance"]);

  function handle(r, p, msg) {
    if (!msg || typeof msg.t !== "string") return;
    if (msg.t === "ping") return send(p, { t: "pong" });
    if (hostOnly.has(msg.t) && (p.role !== "host" || p.status !== "in")) return send(p, { t: "error", message: "Only the host can do that." });
    if (p.status !== "in" && msg.t !== "leave") return;
    const target = msg.id ? r.participants.get(msg.id) : null;
    switch (msg.t) {
      case "signal": {
        const to = r.participants.get(msg.to);
        if (to && to.status === "in" && msg.data && JSON.stringify(msg.data).length < 64000) send(to, { t: "signal", from: p.id, data: msg.data });
        break;
      }
      case "media": {
        for (const k of ["mic", "cam", "screen"]) if (typeof msg[k] === "boolean") p[k] = msg[k];
        if (msg.streams && typeof msg.streams === "object") p.streams = { mic: clean(msg.streams.mic, 80) || null, cam: clean(msg.streams.cam, 80) || null, screen: clean(msg.streams.screen, 80) || null };
        broadcast(r, { t: "updated", p: pub(p) });
        break;
      }
      case "chat": {
        const text = clean(msg.text, 1000);
        if (!text) break;
        const entry = { id: id(), from: p.id, name: p.name, text, at: now() };
        r.chat.push(entry); if (r.chat.length > 300) r.chat.shift();
        broadcast(r, { t: "chat", entry });
        break;
      }
      case "hand": p.hand = Boolean(msg.up); broadcast(r, { t: "updated", p: pub(p) }); break;
      case "react": if (REACTIONS.includes(msg.emoji)) broadcast(r, { t: "react", id: p.id, emoji: msg.emoji }); break;
      case "present": {
        const pr = msg.presentation;
        if (pr === null) { if (!r.presentation || r.presentation.by === p.id || p.role === "host") r.presentation = null; }
        else if (pr && ["file", "screen"].includes(pr.kind)) {
          if (r.presentation && r.presentation.by !== p.id && p.role !== "host") return send(p, { t: "error", message: `${r.presentation.byName} is presenting. Ask them or the host to stop first.` });
          r.presentation = { kind: pr.kind, by: p.id, byName: p.name, fileId: clean(pr.fileId, 64) || null, fileName: clean(pr.fileName, 160), mime: clean(pr.mime, 80), page: Math.max(1, Math.round(Number(pr.page) || 1)), pages: Math.max(1, Math.round(Number(pr.pages) || 1)), streamId: clean(pr.streamId, 80) || null };
        }
        broadcast(r, { t: "presentation", presentation: r.presentation });
        break;
      }
      case "admit": if (target?.status === "waiting") { admit(r, target); notifyHosts(r); } break;
      case "admitAll": for (const w of [...r.participants.values()]) if (w.status === "waiting") admit(r, w); notifyHosts(r); break;
      case "reject": if (target?.status === "waiting") { target.status = "rejected"; send(target, { t: "lobby", status: "rejected", message: "The host declined your request to join." }); target.ws?.close(4003, "rejected"); r.participants.delete(target.id); notifyHosts(r); } break;
      case "start": {
        r.started = true; meetings.markStarted(r.code);
        broadcast(r, { t: "started" });
        const m = meetings.get(r.code);
        // With "enter together" and no individual lobby, everyone waiting walks in at once.
        const waiting = [...r.participants.values()].filter((w) => w.status === "waiting");
        if (!m.lobby) { for (const w of waiting) admit(r, w); }
        else { for (const w of waiting) send(w, { t: "lobby", status: "waiting", lobby: true, started: true, hostPresent: true }); }
        notifyHosts(r);
        break;
      }
      case "muteAll": for (const x of inRoom(r)) if (x !== p) send(x, { t: "forceMute", by: p.name }); break;
      case "lowerHands": for (const x of inRoom(r)) { if (x.hand) { x.hand = false; broadcast(r, { t: "updated", p: pub(x) }); } } break;
      case "inPerson": r.inPerson = Boolean(msg.on); broadcast(r, { t: "inPerson", on: r.inPerson, by: p.name }); break;
      case "remove": if (target && target !== p && target.status === "in") { send(target, { t: "removed", message: "The host removed you from the meeting." }); target.ws?.close(4004, "removed"); leave(r, target, "removed"); } break;
      case "attendance": send(p, { t: "attendance", records: attendance(r.code) }); break;
      case "end": {
        meetings.end(r.code);
        for (const x of [...r.participants.values()]) { send(x, { t: "ended", by: p.name }); if (x.record && !x.record.leftAt) x.record.leftAt = now(); x.ws?.close(4000, "ended"); }
        r.participants.clear(); store.save(); rooms.delete(r.code);
        break;
      }
      case "leave": leave(r, p); p.ws?.close(1000, "left"); break;
    }
  }

  /** Attach an authenticated WebSocket. `auth` = { meeting, role } from the access token. */
  function connect(ws, auth) {
    const r = room(auth.meeting.code);
    let p = null;
    let bucket = 40, last = now();
    const hb = setInterval(() => { if (ws.readyState === 1) ws.ping(); }, 25000);

    ws.on("message", (buf) => {
      const t = now(); bucket = Math.min(40, bucket + ((t - last) / 1000) * 20); last = t;
      if (--bucket < 0) return;
      let msg; try { msg = JSON.parse(buf.toString()); } catch { return; }
      if (!p) {
        if (msg.t !== "hello") return;
        const name = clean(msg.name, 40) || "Guest";
        const clientId = clean(msg.clientId, 64);
        const existing = clientId && [...r.participants.values()].find((x) => x.clientId === clientId && x.role === auth.role);
        if (existing) {
          // Reconnection: keep identity, seat and admission state.
          clearTimeout(r.timers.get(existing.id)); r.timers.delete(existing.id);
          if (existing.ws && existing.ws !== ws) existing.ws.close(4001, "replaced");
          p = existing; p.ws = ws; p.name = name; p.avatar = sanitizeAvatar(msg.avatar);
          if (p.status === "in") {
            send(p, { t: "welcome", you: pub(p), started: r.started, participants: inRoom(r).filter((x) => x !== p).map(pub), presentation: r.presentation, inPerson: r.inPerson, chat: r.chat.slice(-100), meeting: meetings.publicView(auth.meeting), reconnected: true });
            if (p.role === "host") send(p, { t: "waiting", waiting: waitingList(r) });
            broadcast(r, { t: "updated", p: pub(p) }, p);
          } else decideEntry(r, p);
          return;
        }
        p = { id: id(), clientId, ws, name, avatar: sanitizeAvatar(msg.avatar), role: auth.role, status: "new", mic: false, cam: false, screen: false, hand: false, seat: null, streams: { mic: null, cam: null, screen: null } };
        r.participants.set(p.id, p);
        decideEntry(r, p);
        return;
      }
      handle(r, p, msg);
    });

    ws.on("close", () => {
      clearInterval(hb);
      if (!p || p.ws !== ws || !r.participants.has(p.id)) return;
      p.ws = null;
      if (p.status === "in") {
        p.mic = p.cam = p.screen = false;
        broadcast(r, { t: "updated", p: pub(p) });
        r.timers.set(p.id, setTimeout(() => { r.timers.delete(p.id); if (!p.ws) leave(r, p, "disconnected"); }, GRACE_MS));
      } else leave(r, p);
    });
  }

  return { connect, rooms, REACTIONS };
}

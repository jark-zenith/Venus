import { createServer } from "node:http";
import { createReadStream, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { WebSocketServer } from "ws";
import { config } from "./config.mjs";
import { createStore } from "./store.mjs";
import { createMeetingService } from "./meetings.mjs";
import { createRealtime } from "./realtime.mjs";
import { createPayments } from "./billing.mjs";

export function createApp(opts = {}) {
  const cfg = { ...config, ...opts };
  const store = createStore(cfg.persist === false ? null : cfg.dataDir);
  store.data.files ??= {};
  const payments = createPayments({ store, mode: cfg.paymentsMode ?? "disabled" });
  const meetings = createMeetingService({
    store, secret: cfg.secret, publicUrl: cfg.publicUrl, ttlDays: cfg.meetingTtlDays,
    payments, billingRequired: cfg.paymentsRequired ?? true,
  });
  const realtime = createRealtime({ meetings, store });
  const uploadDir = join(cfg.dataDir, "uploads");
  mkdirSync(uploadDir, { recursive: true });

  // Per-IP limiter for credential attempts (brute-force protection).
  const attempts = new Map();
  const limited = (key, max, windowMs) => {
    const t = Date.now(); const a = (attempts.get(key) ?? []).filter((x) => t - x < windowMs);
    a.push(t); attempts.set(key, a); return a.length > max;
  };
  setInterval(() => attempts.clear(), 3600000).unref();

  const json = (res, status, body) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  const readBody = (req, max) => new Promise((ok, fail) => {
    const chunks = []; let size = 0;
    req.on("data", (c) => { size += c.length; if (size > max) { fail(Object.assign(new Error("too large"), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on("end", () => ok(Buffer.concat(chunks)));
    req.on("error", fail);
  });
  const readJson = async (req) => { try { return JSON.parse((await readBody(req, 64 * 1024)).toString() || "{}"); } catch (e) { if (e.status) throw e; throw Object.assign(new Error("bad json"), { status: 400 }); } };
  const ip = (req) => req.socket.remoteAddress ?? "?";
  const bearer = (req, url) => (req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice(7) : url.searchParams.get("token"));

  const UPLOAD_TYPES = { "application/pdf": ".pdf", "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif" };

  async function api(req, res, url) {
    const parts = url.pathname.split("/").filter(Boolean); // ["api", ...]
    if (req.method === "GET" && parts[1] === "config") {
      return json(res, 200, { publicUrl: cfg.publicUrl, iceServers: cfg.iceServers, turnConfigured: cfg.turnConfigured, maxUploadMb: Math.round(cfg.maxUploadBytes / 1048576), payments: payments.publicConfig() });
    }
    if (req.method === "GET" && parts[1] === "health") return json(res, 200, { ok: true });
    if (req.method === "POST" && parts[1] === "payments" && parts[2] === "intents") {
      if (limited(`intent:${ip(req)}`, 20, 3600000)) return json(res, 429, { error: "Too many payment attempts. Please try later." });
      const out = payments.createIntent(await readJson(req));
      return out.error ? json(res, out.status, { error: out.error }) : json(res, out.status, out.intent);
    }
    if (parts[1] === "meetings") {
      const code = parts[2];
      if (req.method === "POST" && !code) {
        if (limited(`create:${ip(req)}`, 30, 3600000)) return json(res, 429, { error: "Too many meetings created from this connection. Please try later." });
        const out = meetings.create(await readJson(req));
        return out.error ? json(res, out.status ?? 400, { error: out.error }) : json(res, 201, out);
      }
      if (req.method === "GET" && code && !parts[3]) {
        const m = meetings.get(code);
        if (!m) return json(res, 404, { error: "That meeting could not be found. Check the link or code." });
        return json(res, 200, { meeting: meetings.publicView(m), url: `${cfg.publicUrl}/meeting/${m.code}` });
      }
      if (req.method === "POST" && code && parts[3] === "access") {
        if (limited(`access:${ip(req)}:${code}`, 12, 600000)) return json(res, 429, { error: "Too many attempts. Please wait a few minutes and try again." });
        const body = await readJson(req);
        const out = meetings.access(code, { password: body.password, hostKey: body.hostKey });
        return json(res, out.status, out.error ? { error: out.error } : { token: out.token, role: out.role, meeting: out.meeting });
      }
      if (req.method === "POST" && code && parts[3] === "files") {
        const auth = meetings.verify(bearer(req, url));
        if (!auth || auth.meeting.code !== code) return json(res, 401, { error: "Your meeting session has expired. Please rejoin." });
        const type = String(req.headers["content-type"] ?? "").split(";")[0];
        if (!UPLOAD_TYPES[type]) return json(res, 415, { error: "Upload a PDF or an image (PNG, JPEG, WebP, GIF). Export PowerPoint decks to PDF first." });
        const body = await readBody(req, cfg.maxUploadBytes);
        if (type === "application/pdf" && body.subarray(0, 5).toString() !== "%PDF-") return json(res, 400, { error: "That file is not a valid PDF." });
        const fileId = randomBytes(12).toString("base64url");
        writeFileSync(join(uploadDir, fileId + UPLOAD_TYPES[type]), body);
        store.data.files[fileId] = { code, type, ext: UPLOAD_TYPES[type], at: Date.now(), name: String(req.headers["x-file-name"] ?? "").slice(0, 160) };
        store.save();
        return json(res, 201, { fileId });
      }
    }
    if (req.method === "GET" && parts[1] === "files" && parts[2]) {
      const f = store.data.files[parts[2]];
      const auth = meetings.verify(bearer(req, url));
      if (!f || !auth || auth.meeting.code !== f.code) return json(res, 404, { error: "File not available." });
      const path = join(uploadDir, parts[2] + f.ext);
      if (!existsSync(path)) return json(res, 404, { error: "File not available." });
      res.writeHead(200, { "content-type": f.type, "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff", "content-disposition": "inline" });
      return createReadStream(path).pipe(res);
    }
    json(res, 404, { error: "Not found" });
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://local");
    try {
      if (url.pathname.startsWith("/api/")) await api(req, res, url);
      else json(res, 404, { error: "Not found" });
    } catch (e) {
      if (!res.headersSent) json(res, e.status ?? 500, { error: e.expose ? e.message : e.status === 413 ? "That file is too large." : e.status === 400 ? "Invalid request." : "Something went wrong." });
      if (!e.status) console.error(e);
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url, "http://local");
    if (url.pathname !== "/ws") return socket.destroy();
    const auth = meetings.verify(url.searchParams.get("token"));
    if (!auth) { socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n"); return socket.destroy(); }
    wss.handleUpgrade(req, socket, head, (ws) => realtime.connect(ws, auth));
  });

  return { server, store, meetings, realtime };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { server, store } = createApp();
  server.listen(config.port, () => console.log(`[Venus meetings] API + realtime on http://localhost:${config.port} (public URL ${config.publicUrl})`));
  const stop = () => { store.flush(); process.exit(0); };
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
}

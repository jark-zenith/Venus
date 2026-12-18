import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

// Minimal .env loader (no dependency). Real environment variables take precedence.
function loadEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
loadEnv(join(here, ".env"));

const dataDir = resolve(process.env.VENUSHQ_DATA_DIR || join(here, "data"));
mkdirSync(dataDir, { recursive: true });

function secret() {
  if (process.env.VENUSHQ_SECRET && process.env.VENUSHQ_SECRET.length >= 32) return process.env.VENUSHQ_SECRET;
  if (process.env.NODE_ENV === "production") throw new Error("VENUSHQ_SECRET (32+ chars) must be set in production.");
  const file = join(dataDir, ".dev-secret");
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600 });
  return readFileSync(file, "utf8").trim();
}

function iceServers() {
  const list = [];
  const stun = process.env.VENUSHQ_STUN_URLS ?? "stun:stun.l.google.com:19302";
  if (stun) list.push({ urls: stun.split(",").map((s) => s.trim()).filter(Boolean) });
  if (process.env.VENUSHQ_TURN_URLS) {
    list.push({
      urls: process.env.VENUSHQ_TURN_URLS.split(",").map((s) => s.trim()),
      username: process.env.VENUSHQ_TURN_USERNAME ?? "",
      credential: process.env.VENUSHQ_TURN_CREDENTIAL ?? "",
    });
  }
  return list;
}

export const config = {
  port: Number(process.env.PORT || 8787),
  dataDir,
  secret: secret(),
  publicUrl: (process.env.VENUSHQ_PUBLIC_URL || process.env.VITE_PUBLIC_APP_URL || "http://localhost:5173").replace(/\/$/, ""),
  maxUploadBytes: Number(process.env.VENUSHQ_MAX_UPLOAD_MB || 25) * 1024 * 1024,
  meetingTtlDays: Number(process.env.VENUSHQ_MEETING_TTL_DAYS || 30),
  iceServers: iceServers(),
  turnConfigured: Boolean(process.env.VENUSHQ_TURN_URLS),
  // Payments: "disabled" (default), "mock" (development only) or a real provider once implemented.
  paymentsMode: process.env.PAYMENTS_MODE || "disabled",
  // New meetings must carry a paid plan. Set PAYMENTS_REQUIRED=0 only for local experiments.
  paymentsRequired: process.env.PAYMENTS_REQUIRED !== "0",
};

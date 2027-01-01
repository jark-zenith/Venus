import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const edge = readFileSync(new URL("../functions/ivy-public-assistant/index.ts", import.meta.url), "utf8");
const config = readFileSync(new URL("../config.toml", import.meta.url), "utf8");
const widget = readFileSync(new URL("../../assets/js/chat-widget.js", import.meta.url), "utf8");
const widgetStyles = readFileSync(new URL("../../assets/css/chat-widget.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../../src/app/App.tsx", import.meta.url), "utf8");
const loader = readFileSync(new URL("../../src/components/layout/IvyWidgetLoader.tsx", import.meta.url), "utf8");
const legacyShell = readFileSync(new URL("../../src/components/layout/LegacyPublicShell.tsx", import.meta.url), "utf8");
const headers = readFileSync(new URL("../../_headers", import.meta.url), "utf8");
const renderConfig = readFileSync(new URL("../../render.yaml", import.meta.url), "utf8");
const vercelConfig = readFileSync(new URL("../../vercel.json", import.meta.url), "utf8");
const prerender = readFileSync(new URL("../../scripts/prerender.mjs", import.meta.url), "utf8");
const legacyIndex = readFileSync(new URL("../../src/legacy-pages/index.html", import.meta.url), "utf8");

test("public Ivy is a separate endpoint and leaves admin Ivy JWT-gated", () => {
  assert.match(config, /\[functions\.ivy-assistant\]\s*verify_jwt = true/);
  assert.match(config, /\[functions\.ivy-public-assistant\]\s*verify_jwt = false/);
  assert.doesNotMatch(edge, /SUPABASE_SERVICE_ROLE_KEY|serviceClient|admin_users|hasAal2|propose_|approveAction|admin_action/i);
});

test("public Ivy reads only active public service catalogue rows", () => {
  assert.match(edge, /SUPABASE_ANON_KEY/);
  assert.match(edge, /from\("service_catalog"\)/);
  assert.match(edge, /eq\("is_active", true\)/);
  assert.match(edge, /select\("title,description,category,packages,sort_order"\)/);
  assert.doesNotMatch(edge, /SUPABASE_SERVICE_ROLE_KEY|from\("visitor_messages"\)|from\("admin_users"\)/);
});

test("chat is read-only and uses the server-side Anthropic credential", () => {
  assert.match(edge, /Deno\.env\.get\("ANTHROPIC_API_KEY"\)/);
  assert.match(edge, /api\.anthropic\.com\/v1\/messages/);
  assert.match(edge, /claude-sonnet-5-5/);
  assert.match(edge, /Do not create accounts, submit forms, make purchases/);
  assert.match(edge, /Do not claim to have accessed or read their private account records/);
  assert.doesNotMatch(widget, /ANTHROPIC_API_KEY|ELEVENLABS_API_KEY|xi-api-key/);
});

test("voice transcription and speech use ElevenLabs from the Edge Function only", () => {
  assert.match(edge, /api\.elevenlabs\.io\/v1\/speech-to-text/);
  assert.match(edge, /scribe_v3/);
  assert.match(edge, /api\.elevenlabs\.io\/v1\/text-to-speech/);
  assert.match(edge, /eleven_flash_v2_5/);
  assert.match(edge, /Deno\.env\.get\("ELEVENLABS_API_KEY"\)/);
  assert.match(widget, /getUserMedia/);
  assert.match(widget, /mode: "transcribe"/);
  assert.match(widget, /mode: "speak"/);
});

test("floating Ivy loads on React and legacy public routes but is destroyed on admin routes", () => {
  assert.match(loader, /export function IvyWidgetLoader/);
  assert.match(loader, /pathname\.startsWith\("\/admin"\)/);
  assert.match(loader, /VENUS_CHAT_WIDGET_DESTROY__/);
  assert.match(app, /<IvyWidgetLoader \/>/);
  assert.match(legacyShell, /<IvyWidgetLoader \/>/);
  assert.doesNotMatch(legacyShell, /<ReportIssueWidget position="right" \/>/);
  assert.match(widget, /IVY_AGENT_ID = "agent_5501mb68hmkff5gtfrj1zdwfrgxp"/);
  assert.match(widget, /agentId: IVY_AGENT_ID/);
  assert.match(widget, /Ask Ivy/);
  assert.match(widget, /window\.location\.pathname\.startsWith\("\/admin"\)/);
});

test("public Ivy live voice endpoints are allowed by every app Content Security Policy", () => {
  for (const policySource of [headers, renderConfig, vercelConfig, prerender, legacyIndex]) {
    const policyTokens = policySource.replace(/["'\\]/g, " ").split(/\s+/).map((token) => token.replace(/[;,]+$/g, ""));
    const allowedOrigins = new Set(policyTokens);
    assert.ok(allowedOrigins.has("https://api.elevenlabs.io"));
    assert.ok(allowedOrigins.has("wss://api.elevenlabs.io"));
  }
});

test("Ivy rate limits requests and bounds message and recording sizes", () => {
  assert.match(edge, /RATE_LIMIT_MAX = 30/);
  assert.match(edge, /consume_edge_rate_limit/);
  assert.doesNotMatch(edge, /rateLimitBuckets/);
  assert.match(edge, /length > 12/);
  assert.match(edge, /length > 2000/);
  assert.match(edge, /MAX_AUDIO_BASE64_CHARS/);
  assert.match(widget, /MAX_RECORDING_MS = 15000/);
});

test("Ivy and Report an issue have separate collision-safe screen zones", () => {
  assert.match(widget, /venus-ivy-open/);
  assert.match(widgetStyles, /body\.venus-ivy-open \.venus-report-issue-button/);
  assert.match(widgetStyles, /top: calc\(12px \+ env\(safe-area-inset-top/);
  assert.match(widgetStyles, /height: min\(690px, calc\(100dvh - 150px/);
  assert.match(widgetStyles, /height: min\(640px, calc\(100dvh - 170px/);
  assert.match(widgetStyles, /venus-chat-messages > \.venus-chat-message-assistant:first-child/);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const edge = readFileSync(new URL("../functions/gemma-assistant/index.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../migrations/20261230120000_gemma_assistant_expanded_actions.sql", import.meta.url), "utf8");
const page = readFileSync(new URL("../../src/features/admin/GemmaPage.tsx", import.meta.url), "utf8");
const voiceSession = readFileSync(new URL("../functions/gemma-voice-session/index.ts", import.meta.url), "utf8");
const routes = readFileSync(new URL("../../src/app/routes.json", import.meta.url), "utf8");

test("Gemma is owner-gated without forcing AAL2 on the owner session", () => {
  assert.doesNotMatch(edge, /hasAal2\(req\)|mfa_required/);
  assert.match(edge, /from\("admin_users"\)/);
  assert.match(edge, /authentication_required/);
  assert.match(edge, /administrator_access_required/);
});

test("Gemma reads the live Venus service catalogue", () => {
  assert.match(edge, /name === "list_services"/);
  assert.match(edge, /public\.service_catalog/);
  assert.match(edge, /input\.include_inactive !== true/);
  assert.match(edge, /https:\/\/venuswork\.co\.ke/);
});

test("Gemma writes only through the approval queue", () => {
  assert.match(edge, /name\.startsWith\("propose_"\)/);
  assert.match(edge, /createPendingAction/);
  assert.match(edge, /approveAction/);
  assert.match(edge, /rejectAction/);
});

test("ElevenLabs credentials are read only from server environment", () => {
  assert.match(edge, /Deno\.env\.get\("ELEVENLABS_API_KEY"\)/);
  assert.match(edge, /mode === "status"/);
  assert.match(edge, /Deno\.env\.get\("ANTHROPIC_API_KEY"\)/);
  assert.doesNotMatch(edge, /xi-[A-Za-z0-9_-]{24,}/);
});

test("The approval constraint includes the expanded action set", () => {
  for (const action of ["update_shop_product", "update_shop_order_fulfillment", "update_project", "update_project_task", "update_workspace_settings", "update_showcase_item", "end_host_meeting"]) {
    assert.match(migration, new RegExp("'" + action + "'"));
  }
});

test("Gemma UI is owner-gated and provider keys stay server-side", () => {
  assert.match(page, /my_staff_access/);
  assert.match(page, /voiceStatus/);
  assert.match(page, /assistantMode/);
  assert.match(page, /Conversation\.startSession/);
  assert.match(page, /Live call/);
  assert.match(page, /Enter to send/);
  assert.match(page, /ask_venus_gemma/);
  assert.doesNotMatch(page, /What Gemma can manage|Approval queue/);
  assert.match(page, /fixed bottom-24/);
  assert.doesNotMatch(page, /ANTHROPIC_API_KEY|ELEVENLABS_API_KEY|xi-api-key/);
  assert.match(routes, /\/admin\/saas\/gemma/);
});

test("Owner admin layout mounts a floating Gemma launcher outside the dedicated assistant page", () => {
  const layout = readFileSync(new URL("../../src/features/admin/AdminLayout.tsx", import.meta.url), "utf8");
  assert.match(layout, /GemmaPage embedded/);
  assert.match(layout, /Open Gemma assistant/);
  assert.match(layout, /access\.isOwner/);
});

test("Gemma uses verified ElevenLabs speech models and default voice", () => {
  assert.match(edge, /model_id", "scribe_v3"/);
  assert.match(edge, /6fLd3vCll0LutxnciLI8/);
  assert.match(edge, /eleven_flash_v2_5/);
});

test("Gemma revalidates fulfilment before applying it", () => {
  assert.match(edge, /Only paid, non-test Venus Shop orders can be fulfilled/);
  assert.match(edge, /Gemma cannot cancel a paid Movie Shop order/);
  assert.match(edge, /This Host Meeting is no longer active/);
});

test("Pending approvals survive navigation away from Gemma", () => {
  assert.match(edge, /mode === "pending_actions"/);
  assert.match(edge, /name === "list_pending_actions"/);
  assert.match(page, /mode: "pending_actions"/);
});

test("Gemma can hand tasks to Grok Bot without exposing the webhook secret", () => {
  const handoff = readFileSync(new URL("../functions/grok-handoff/index.ts", import.meta.url), "utf8");
  const shared = readFileSync(new URL("../functions/_shared/grok-handoff.ts", import.meta.url), "utf8");
  const docs = readFileSync(new URL("../../docs/GROK_BOT.md", import.meta.url), "utf8");
  assert.match(edge, /name: "handoff_to_grok_bot"/);
  assert.match(edge, /name: "list_grok_handoffs"/);
  assert.match(edge, /sendGrokHandoff/);
  assert.match(edge, /grok_handoffs: grokHandoffs/);
  assert.match(handoff, /administrator_access_required/);
  assert.match(handoff, /from\("admin_users"\)/);
  assert.match(shared, /GROK_BOT_WEBHOOK_SECRET/);
  assert.match(shared, /GROK_BOT_WEBHOOK_URL/);
  assert.match(shared, /Authorization: "Bearer " \+ webhookSecret/);
  assert.match(page, /Ask Grok Bot/);
  assert.match(page, /grok-handoff/);
  assert.match(page, /table: "grok_handoffs"/);
  assert.doesNotMatch(page, /GROK_BOT_WEBHOOK_SECRET|GROK_BOT_WEBHOOK_URL|api2\.cursor\.sh/);
  assert.match(docs, /supabase secrets set GROK_BOT_WEBHOOK_SECRET/);
});

test("Gemma live voice sessions require an authenticated Venus owner", () => {
  assert.match(voiceSession, /auth\.getUser/);
  assert.match(voiceSession, /my_staff_access/);
  assert.match(voiceSession, /is_owner/);
  assert.match(voiceSession, /get_signed_url/);
  assert.match(voiceSession, /ELEVENLABS_API_KEY/);
  assert.match(voiceSession, /Access-Control-Allow-Origin/);
  assert.doesNotMatch(voiceSession, /SUPABASE_SERVICE_ROLE_KEY/);
});

test("Gemma chat does not return approval payloads to the browser", () => {
  assert.match(edge, /pendingActions\.push\(pending\)/);
  assert.doesNotMatch(edge, /pendingActions\.push\(\{ \.\.\.pending, payload: proposal\.payload \}\)/);
});

test("Gemma lists only the signed-in owner's Grok Bot handoffs", () => {
  const handoff = readFileSync(new URL("../functions/grok-handoff/index.ts", import.meta.url), "utf8");
  assert.match(edge, /eq\("created_by", actorId\)/);
  assert.match(handoff, /eq\("created_by", actor\.id\)/);
});

test("Gemma UI surfaces Edge Function error messages and keeps pending approvals after clearing chat", () => {
  assert.match(page, /functionErrorMessage/);
  assert.match(page, /payload\?\.error === "mfa_required"/);
  assert.match(page, /Admin actions need two-factor authentication/);
  assert.match(page, /payload\?\.error/);
  assert.match(page, /mergePendingActions/);
  assert.match(page, /mode: "pending_actions"/);
  assert.doesNotMatch(page, /setPendingActions\(\[\]\)/);
});

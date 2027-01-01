import { createClient } from "jsr:@supabase/supabase-js@2";
import { hasAal2 } from "../_shared/jwt-aal.js";
const AGENT_ID = "agent_7901mb68hqqnftp91nvepc7kgs8z";
const ORIGINS = [Deno.env.get("SITE_ORIGIN") ?? "", "https://venuswork.co.ke", "https://www.venuswork.co.ke"].filter(Boolean).map((v) => v.replace(/\/+$/, ""));
function cors(req: Request): HeadersInit { const origin = req.headers.get("Origin") ?? ""; return { "Access-Control-Allow-Origin": ORIGINS.includes(origin) ? origin : "null", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin" }; }
function json(req: Request, body: unknown, status = 200): Response { return new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store" } }); }
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  if (!ORIGINS.includes(req.headers.get("Origin") ?? "")) return json(req, { error: "origin_not_allowed" }, 403);
  try {
    const authorization = req.headers.get("Authorization") ?? "";
    if (!authorization.startsWith("Bearer ")) return json(req, { error: "unauthorized" }, 401);
    const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY"), elevenLabsKey = Deno.env.get("ELEVENLABS_API_KEY");
    if (!url || !key || !elevenLabsKey) return json(req, { error: "voice_service_not_configured", message: "Gemma voice sessions are not configured yet." }, 503);
    const supabase = createClient(url, key, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) return json(req, { error: "unauthorized" }, 401);
    if (!hasAal2(req)) return json(req, { error: "mfa_required" }, 403);
    const { data: access, error: accessError } = await supabase.rpc("my_staff_access");
    if (accessError || (access as { is_owner?: unknown } | null)?.is_owner !== true) return json(req, { error: "owner_access_required" }, 403);
    const response = await fetch(`https://api.elevenlabs.io/v1/convai/conversation/get_signed_url?agent_id=${encodeURIComponent(AGENT_ID)}`, { headers: { "xi-api-key": elevenLabsKey, Accept: "application/json" } });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || typeof payload.signed_url !== "string") { console.error("Gemma signed-session request failed", { status: response.status, detail: payload.detail ?? payload.message ?? "provider_error" }); return json(req, { error: "voice_session_unavailable", message: "ElevenLabs could not start a Gemma voice session. Please try again." }, 502); }
    return json(req, { ok: true, signed_url: payload.signed_url });
  } catch (error) { console.error("Gemma voice session error", error instanceof Error ? error.message : "unknown_error"); return json(req, { error: "voice_session_failed", message: "Gemma could not start a voice session. Please try again." }, 500); }
});

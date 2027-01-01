import { createClient } from "jsr:@supabase/supabase-js@2";
import { hasAal2 } from "../_shared/jwt-aal.js";
import { GROK_HANDOFF_SELECT, sendGrokHandoff } from "../_shared/grok-handoff.ts";

const SITE_ORIGINS = [
  Deno.env.get("SITE_ORIGIN") ?? "",
  "https://venuswork.co.ke",
  "https://www.venuswork.co.ke",
  "https://venus-work.onrender.com",
].filter(Boolean).map((origin) => origin.replace(/\/+$/, ""));

function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get("Origin") ?? "";
  return {
    "Access-Control-Allow-Origin": SITE_ORIGINS.includes(origin) ? origin : "null",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function serviceClient() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function userClient(req: Request) {
  const key = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
  return createClient(Deno.env.get("SUPABASE_URL")!, key, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  try {
    const user = userClient(req);
    const { data: authData, error: authError } = await user.auth.getUser();
    const actor = authData?.user;
    if (authError || !actor) return json(req, { error: "authentication_required" }, 401);
    if (!hasAal2(req)) return json(req, { error: "mfa_required" }, 403);

    const admin = serviceClient();
    const { data: adminRow, error: adminError } = await admin.from("admin_users").select("user_id").eq("user_id", actor.id).maybeSingle();
    if (adminError || !adminRow) return json(req, { error: "administrator_access_required" }, 403);

    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return json(req, { error: "invalid_request" }, 400); }
    const mode = String(body.mode ?? "send");

    if (mode === "list") {
      const { data, error } = await admin
        .from("grok_handoffs")
        .select(GROK_HANDOFF_SELECT)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw new Error(error.message);
      return json(req, { ok: true, handoffs: data ?? [] });
    }

    if (mode !== "send") return json(req, { error: "invalid_mode" }, 400);

    const handoff = await sendGrokHandoff(admin, {
      actorId: actor.id,
      adminEmail: String(actor.email ?? ""),
      task: body.task,
      context: body.context,
    });
    return json(req, { ok: handoff.status !== "failed", handoff });
  } catch (error) {
    console.error("Grok Bot handoff request failed", error instanceof Error ? error.message : "unknown_error");
    return json(req, {
      error: "grok_handoff_failed",
      message: error instanceof Error ? error.message : "Please try again.",
    }, 500);
  }
});

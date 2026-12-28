import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("SITE_ORIGIN") ?? "https://venuswork.co.ke",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });

function readiness(provider: "paystack" | "mpesa") {
  if (provider === "paystack") {
    const live = (Deno.env.get("PAYSTACK_SECRET_KEY") ?? "").startsWith("sk_live_");
    const test = (Deno.env.get("PAYSTACK_SECRET_KEY") ?? "").startsWith("sk_test_")
      || (Deno.env.get("PAYSTACK_TEST_SECRET_KEY") ?? "").startsWith("sk_test_");
    return { configured: live || test, live, mode: live ? "live" : test ? "test" : "unavailable" };
  }
  const ready = Deno.env.get("MPESA_ENV") === "production"
    && Deno.env.get("MPESA_TRANSACTION_TYPE") === "CustomerBuyGoodsOnline"
    && Boolean(Deno.env.get("MPESA_CONSUMER_KEY") && Deno.env.get("MPESA_CONSUMER_SECRET")
      && Deno.env.get("MPESA_SHORTCODE") && Deno.env.get("MPESA_PARTYB") === Deno.env.get("MPESA_SHORTCODE")
      && Deno.env.get("MPESA_PASSKEY") && Deno.env.get("MPESA_CALLBACK_URL") && Deno.env.get("MPESA_CALLBACK_TOKEN"));
  return { configured: ready, live: ready, mode: ready ? "live" : "unavailable" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return json({ error: "unauthorized" }, 401);
  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user || user.is_anonymous) return json({ error: "unauthorized" }, 401);
  // Match the exact owner gate used by RequireOwner in the admin application.
  const { data: access, error: accessError } = await userClient.rpc("my_staff_access");
  if (accessError) return json({ error: "access_check_failed" }, 500);
  if (access?.is_owner !== true) return json({ error: "owner_access_required" }, 403);
  let body: { action?: string; provider?: string; enabled?: boolean };
  try { body = await req.json(); } catch { return json({ error: "invalid_request" }, 400); }
  const action = String(body.action ?? "get");
  if (action === "set") {
    const provider = body.provider;
    if (!["paystack", "mpesa"].includes(String(provider)) || typeof body.enabled !== "boolean") return json({ error: "invalid_provider_setting" }, 400);
    const ready = readiness(provider as "paystack" | "mpesa");
    if (body.enabled && !ready.configured) return json({ error: "provider_not_configured" }, 409);
    const { error } = await admin.from("payment_provider_settings").upsert({
      provider, enabled: body.enabled, updated_by: user.id, updated_at: new Date().toISOString(),
    }, { onConflict: "provider" });
    if (error) return json({ error: "could_not_update_provider" }, 500);
    await admin.from("audit_log").insert({
      actor_id: user.id, action: "PAYMENT_PROVIDER_TOGGLED", entity: "payment_provider_settings",
      entity_id: provider, meta: { provider, enabled: body.enabled },
    });
  } else if (action !== "get") return json({ error: "unknown_action" }, 400);
  const { data: rows, error } = await admin.from("payment_provider_settings").select("provider,enabled,updated_at");
  if (error) return json({ error: "could_not_load_providers" }, 500);
  const settings = Object.fromEntries((rows ?? []).map((row) => [row.provider, row]));
  const providers = (["paystack", "mpesa"] as const).map((provider) => {
    const state = readiness(provider);
    return {
      provider, enabled: settings[provider]?.enabled === true,
      configured: state.configured, live: state.live,
      mode: state.mode, updatedAt: settings[provider]?.updated_at ?? null,
    };
  });
  return json({ providers });
});

import { createClient } from "jsr:@supabase/supabase-js@2";
import { hasAal2 } from "../_shared/jwt-aal.js";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("SITE_ORIGIN") ?? "https://venuswork.co.ke",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  Vary: "Origin",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });

function mpesaConfigurationIssues(): string[] {
  const shortcode = Deno.env.get("MPESA_SHORTCODE") ?? "";
  const partyB = Deno.env.get("MPESA_PARTYB") ?? "";
  const callbackUrl = Deno.env.get("MPESA_CALLBACK_URL") ?? "";
  let callbackIsHttps = false;
  try { callbackIsHttps = new URL(callbackUrl).protocol === "https:"; } catch { /* reported below */ }
  const checks: Array<[string, boolean]> = [
    ["MPESA_ENV must be production", Deno.env.get("MPESA_ENV") === "production"],
    ["MPESA_TRANSACTION_TYPE must be CustomerBuyGoodsOnline", Deno.env.get("MPESA_TRANSACTION_TYPE") === "CustomerBuyGoodsOnline"],
    ["MPESA_CONSUMER_KEY is missing", Boolean(Deno.env.get("MPESA_CONSUMER_KEY"))],
    ["MPESA_CONSUMER_SECRET is missing", Boolean(Deno.env.get("MPESA_CONSUMER_SECRET"))],
    ["MPESA_SHORTCODE is missing", Boolean(shortcode)],
    ["MPESA_PARTYB (approved Buy Goods Till number) is missing", Boolean(partyB)],
    ["MPESA_PASSKEY is missing", Boolean(Deno.env.get("MPESA_PASSKEY"))],
    ["MPESA_CALLBACK_URL must be a valid HTTPS URL", callbackIsHttps],
    ["MPESA_CALLBACK_TOKEN is missing", Boolean(Deno.env.get("MPESA_CALLBACK_TOKEN"))],
  ];
  return checks.filter(([, passed]) => !passed).map(([issue]) => issue);
}

async function checkDarajaOAuth(): Promise<boolean> {
  const base = Deno.env.get("MPESA_ENV") === "production"
    ? "https://api.safaricom.co.ke"
    : "https://sandbox.safaricom.co.ke";
  const key = Deno.env.get("MPESA_CONSUMER_KEY")!;
  const secret = Deno.env.get("MPESA_CONSUMER_SECRET")!;
  const response = await fetch(`${base}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: "Basic " + btoa(`${key}:${secret}`) },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) return false;
  const payload = await response.json().catch(() => ({}));
  return typeof payload.access_token === "string" && payload.access_token.length > 0;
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
  if (!hasAal2(req)) return json({ error: "mfa_required" }, 403);
  const { data: access, error: accessError } = await userClient.rpc("my_staff_access");
  if (accessError) return json({ error: "access_check_failed" }, 500);
  if (access?.is_owner !== true) return json({ error: "owner_access_required" }, 403);

  let body: { action?: string; provider?: string; enabled?: boolean };
  try { body = await req.json(); } catch { return json({ error: "invalid_request" }, 400); }
  const action = String(body.action ?? "get");
  const issues = mpesaConfigurationIssues();
  const ready = issues.length === 0;

  if (action === "test_connection") {
    if (!ready) return json({ error: "provider_not_configured", issues }, 409);
    try {
      const authenticated = await checkDarajaOAuth();
      return json({
        daraja: {
          authenticated,
          environment: Deno.env.get("MPESA_ENV"),
          checkedAt: new Date().toISOString(),
        },
      }, authenticated ? 200 : 502);
    } catch {
      return json({
        error: "daraja_connection_unreachable",
        daraja: {
          authenticated: false,
          environment: Deno.env.get("MPESA_ENV"),
          checkedAt: new Date().toISOString(),
        },
      }, 502);
    }
  }

  if (action === "set") {
    if (body.provider !== "mpesa" || typeof body.enabled !== "boolean") {
      return json({ error: "only_mpesa_is_supported" }, 400);
    }
    if (body.enabled && !ready) return json({ error: "provider_not_configured", issues }, 409);
    const { error } = await admin.from("payment_provider_settings").upsert({
      provider: "mpesa", enabled: body.enabled, updated_by: user.id, updated_at: new Date().toISOString(),
    }, { onConflict: "provider" });
    if (error) return json({ error: "could_not_update_provider" }, 500);
    await admin.from("payment_provider_settings").update({ enabled: false, updated_by: user.id, updated_at: new Date().toISOString() }).eq("provider", "paystack");
    await admin.from("audit_log").insert({
      actor_id: user.id, action: "PAYMENT_PROVIDER_TOGGLED", entity: "payment_provider_settings",
      entity_id: "mpesa", meta: { provider: "mpesa", enabled: body.enabled },
    });
  } else if (action !== "get") return json({ error: "unknown_action" }, 400);

  const { data: row, error } = await admin.from("payment_provider_settings")
    .select("enabled,updated_at").eq("provider", "mpesa").maybeSingle();
  if (error) return json({ error: "could_not_load_provider" }, 500);
  return json({ providers: [{
    provider: "mpesa", enabled: row?.enabled === true, configured: ready, live: ready,
    mode: ready ? "live" : "unavailable", updatedAt: row?.updated_at ?? null, issues,
  }] });
});

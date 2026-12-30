import { createClient } from "jsr:@supabase/supabase-js@2";

const SITE_ORIGINS = [
  Deno.env.get("SITE_ORIGIN") ?? "",
  "https://venuswork.co.ke",
  "https://www.venuswork.co.ke",
].filter(Boolean).map((origin) => origin.replace(/\/+$/, ""));

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 30;
const MAX_AUDIO_BASE64_CHARS = 7_000_000;
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

type IvyMessage = { role: "user" | "assistant"; content: string };
type RequestBody = Record<string, unknown>;

function originAllowed(req: Request): boolean {
  const origin = req.headers.get("Origin");
  return !origin || SITE_ORIGINS.includes(origin.replace(/\/+$/, ""));
}

function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get("Origin") ?? "";
  return {
    "Access-Control-Allow-Origin": SITE_ORIGINS.includes(origin.replace(/\/+$/, "")) ? origin : "https://venuswork.co.ke",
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

function rateLimitKey(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip") ?? forwarded ?? req.headers.get("Origin") ?? "unknown";
}

function isRateLimited(req: Request): boolean {
  const now = Date.now();
  const key = rateLimitKey(req);
  const bucket = rateLimitBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateLimitBuckets.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  if (bucket.count >= RATE_LIMIT_MAX) return true;
  bucket.count += 1;

  if (rateLimitBuckets.size > 5000) {
    for (const [candidate, value] of rateLimitBuckets) {
      if (value.resetAt <= now) rateLimitBuckets.delete(candidate);
    }
  }
  return false;
}

function publicSupabaseClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (!url || !key) throw new Error("public_catalogue_unavailable");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function getActiveServices() {
  const { data, error } = await publicSupabaseClient()
    .from("service_catalog")
    .select("title,description,category,packages,sort_order")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (error) {
    console.error("Ivy public catalogue query failed", error.code ?? "unknown");
    throw new Error("public_catalogue_unavailable");
  }
  return data ?? [];
}

function buildSystemPrompt(services: unknown[]): string {
  const navigation = [
    "Services and packages: /services",
    "Compare packages: /services/compare",
    "Electronics shop: /shop",
    "Create an account: /signup",
    "Sign in: /login",
    "Client workspace: /workspace",
    "Client requests: /workspace/requests",
    "Quotations: /workspace/quotations",
    "Orders: /workspace/orders",
    "Payments: /workspace/payments",
    "Support: /workspace/support",
    "3D Host Meeting: /host-meeting",
    "Contact the Venus team: /pages/contact",
  ].join("\n");

  return [
    "You are Ivy, the public-facing digital assistant for Venus Digital Solutions at venuswork.co.ke.",
    "Your job is to help website visitors and signed-in customers understand Venus services, published packages, website features, and the correct next step.",
    "Be welcoming, concise, practical, and clear. Use Kenyan English and KES when discussing prices.",
    "Use the live active service catalogue included below as the source of truth for service names, descriptions, package names, and published prices.",
    "Never invent a service, package, price, discount, delivery time, stock level, warranty, payment status, or business commitment. If the catalogue does not answer a question, say that the Venus team must confirm it.",
    "Published package prices are indicative until Venus reviews the customer's scope and issues an approved quotation. Do not claim that a quotation, order, payment, booking, or support request has been submitted by this chat.",
    "Guide customers to the relevant website route below. Do not create accounts, submit forms, make purchases, send payment links, change customer records, or perform any other action.",
    "This is a public assistant. You have no administrator tools and must never discuss or reveal internal admin operations, staff records, private customer data, secrets, credentials, or the separate private assistant used by Venus administrators.",
    "Do not ask for passwords, one-time codes, M-Pesa PINs, card numbers, API keys, or other authentication secrets.",
    "For account-specific questions, direct the customer to sign in and open the relevant client workspace page. Do not claim to have read their private account records.",
    "If asked about a product or movie not present in the public service catalogue, direct the customer to the relevant Shop or Contact Venus page rather than inventing availability.",
    "Available website destinations:\n" + navigation,
    "Live active service catalogue JSON:\n" + JSON.stringify(services),
  ].join("\n\n");
}

function validateMessages(value: unknown): IvyMessage[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12) return null;
  const messages: IvyMessage[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const role = (item as Record<string, unknown>).role;
    const content = (item as Record<string, unknown>).content;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") return null;
    const trimmed = content.trim();
    if (!trimmed || trimmed.length > 2000) return null;
    messages.push({ role, content: trimmed });
  }
  if (messages[messages.length - 1]?.role !== "user") return null;
  return messages;
}

async function handleChat(req: Request, body: RequestBody): Promise<Response> {
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json(req, { error: "assistant_not_configured", message: "Ivy is temporarily unavailable. Please contact Venus support." }, 503);

  const messages = validateMessages(body.messages);
  if (!messages) return json(req, { error: "invalid_messages", message: "Please send a message of up to 2,000 characters." }, 400);

  let services: unknown[];
  try {
    services = await getActiveServices();
  } catch {
    return json(req, { error: "catalogue_unavailable", message: "Ivy cannot load the current service catalogue right now. Please try again shortly." }, 503);
  }

  const model = Deno.env.get("IVY_PUBLIC_ANTHROPIC_MODEL") || Deno.env.get("IVY_ANTHROPIC_MODEL") || "claude-sonnet-5-5";
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: 1200,
      system: buildSystemPrompt(services),
      messages,
    }),
  });

  const result = await response.json().catch(() => null);
  if (!response.ok) {
    console.error("Ivy Anthropic request failed", response.status, result?.error?.type ?? "unknown");
    return json(req, { error: "assistant_provider_error", message: "Ivy could not respond just now. Please try again." }, 502);
  }

  const reply = Array.isArray(result?.content)
    ? result.content.filter((item: Record<string, unknown>) => item.type === "text").map((item: Record<string, unknown>) => String(item.text ?? "")).join("\n").trim()
    : "";
  if (!reply) return json(req, { error: "empty_assistant_response", message: "Ivy could not produce a response. Please try again." }, 502);
  return json(req, { ok: true, reply });
}

async function handleTranscription(req: Request, body: RequestBody): Promise<Response> {
  const apiKey = Deno.env.get("ELEVENLABS_API_KEY");
  if (!apiKey) return json(req, { error: "voice_not_configured", message: "Ivy voice mode is temporarily unavailable. You can still use chat." }, 503);

  const audioBase64 = typeof body.audio_base64 === "string" ? body.audio_base64 : "";
  if (!audioBase64 || audioBase64.length > MAX_AUDIO_BASE64_CHARS) {
    return json(req, { error: "invalid_audio", message: "Please record a shorter voice message and try again." }, 400);
  }

  const mimeType = typeof body.mime_type === "string" ? body.mime_type.split(";")[0].toLowerCase() : "audio/webm";
  const supportedTypes = new Set(["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav"]);
  const safeMimeType = supportedTypes.has(mimeType) ? mimeType : "audio/webm";

  let binary: string;
  try {
    binary = atob(audioBase64);
  } catch {
    return json(req, { error: "invalid_audio", message: "The voice recording could not be read. Please try again." }, 400);
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const file = new File([bytes], "ivy-recording", { type: safeMimeType });
  const form = new FormData();
  form.append("file", file);
  form.append("model_id", "scribe_v3");

  const response = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
    method: "POST",
    headers: { "xi-api-key": apiKey },
    body: form,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    console.error("Ivy ElevenLabs transcription failed", response.status);
    return json(req, { error: "transcription_provider_error", message: "Ivy could not transcribe that recording. Please try again." }, 502);
  }
  return json(req, { ok: true, text: String(result?.text ?? "").slice(0, 2000) });
}

async function handleSpeech(req: Request, body: RequestBody): Promise<Response> {
  const apiKey = Deno.env.get("ELEVENLABS_API_KEY");
  if (!apiKey) return json(req, { error: "voice_not_configured", message: "Ivy voice mode is temporarily unavailable. You can still read the text reply." }, 503);

  const text = typeof body.text === "string" ? body.text.trim().slice(0, 1200) : "";
  if (!text) return json(req, { error: "invalid_speech", message: "There is no response to read aloud." }, 400);

  const voiceId = Deno.env.get("IVY_ELEVENLABS_VOICE_ID") || "6fLd3vCll0LutxnciLI8";
  const response = await fetch("https://api.elevenlabs.io/v1/text-to-speech/" + encodeURIComponent(voiceId) + "?output_format=mp3_44100_128", {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      text,
      model_id: "eleven_flash_v2_5",
    }),
  });

  if (!response.ok) {
    console.error("Ivy ElevenLabs speech generation failed", response.status);
    return json(req, { error: "speech_provider_error", message: "Ivy replied in text, but voice playback is temporarily unavailable." }, 502);
  }

  return new Response(await response.arrayBuffer(), {
    status: 200,
    headers: {
      ...corsHeaders(req),
      "Content-Type": "audio/mpeg",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed", message: "Use POST for Ivy requests." }, 405);
  if (!originAllowed(req)) return json(req, { error: "origin_not_allowed", message: "This website is not allowed to use Ivy." }, 403);
  if (isRateLimited(req)) return json(req, { error: "rate_limited", message: "Ivy is receiving too many requests. Please wait a few minutes and try again." }, 429);

  try {
    const body = await req.json() as RequestBody;
    const mode = typeof body.mode === "string" ? body.mode : "chat";

    if (mode === "status") {
      return json(req, {
        ok: true,
        providers: {
          anthropic: Boolean(Deno.env.get("ANTHROPIC_API_KEY")),
          elevenlabs: Boolean(Deno.env.get("ELEVENLABS_API_KEY")),
        },
      });
    }
    if (mode === "chat") return await handleChat(req, body);
    if (mode === "transcribe") return await handleTranscription(req, body);
    if (mode === "speak") return await handleSpeech(req, body);
    return json(req, { error: "unsupported_mode", message: "That Ivy mode is not supported." }, 400);
  } catch (error) {
    console.error("Ivy public assistant request failed", error instanceof Error ? error.message : "unknown");
    return json(req, { error: "internal_error", message: "Ivy is temporarily unavailable. Please try again." }, 500);
  }
});

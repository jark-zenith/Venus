import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * React pages share the page-wide Supabase client created by
 * /assets/js/supabase-config.js (window.getVenusSupabaseClient), so legacy
 * scripts and React never run competing session-refresh timers.
 * The SDK itself is loaded from the pinned, integrity-checked CDN build; the
 * npm package is a type-only dev dependency and is never bundled.
 */

const SUPABASE_CDN = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0";
const SUPABASE_SRI = "sha384-WNkkpSDVun++lc5olg6hk3UJoG6WIndnfdfLtjOTYBJYWqroRMUETn46wGgXAmM5";
const CONFIG_SCRIPT = "/assets/js/supabase-config.js";

declare global {
  interface Window {
    supabase?: { createClient: (...args: unknown[]) => SupabaseClient };
    VENUS_SUPABASE_CONFIG?: Readonly<{ url: string; publishableKey: string }>;
    getVenusSupabaseClient?: () => SupabaseClient;
  }
}

function loadScript(src: string, integrity?: string): Promise<void> {
  const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
  return new Promise((resolve, reject) => {
    const script = existing ?? document.createElement("script");
    const done = () => resolve();
    const failed = () => reject(new Error("Venus could not load its secure connection. Check your network and refresh."));
    if (existing && (existing.dataset.loaded === "true" || (src === SUPABASE_CDN && window.supabase))) {
      resolve();
      return;
    }
    script.addEventListener("load", () => {
      script.dataset.loaded = "true";
      done();
    });
    script.addEventListener("error", failed);
    if (!existing) {
      script.src = src;
      script.async = true;
      if (integrity) {
        script.integrity = integrity;
        script.crossOrigin = "anonymous";
      }
      document.head.appendChild(script);
    }
  });
}

let pending: Promise<SupabaseClient> | null = null;

export function getSupabase(): Promise<SupabaseClient> {
  if (window.supabase?.createClient && typeof window.getVenusSupabaseClient === "function") {
    return Promise.resolve(window.getVenusSupabaseClient());
  }
  pending ??= (async () => {
    if (!window.supabase?.createClient) await loadScript(SUPABASE_CDN, SUPABASE_SRI);
    if (typeof window.getVenusSupabaseClient !== "function") await loadScript(CONFIG_SCRIPT);
    if (!window.supabase?.createClient || typeof window.getVenusSupabaseClient !== "function") {
      throw new Error("Venus could not start its secure connection. Please refresh the page.");
    }
    return window.getVenusSupabaseClient();
  })().catch((error: unknown) => {
    pending = null;
    throw error;
  });
  return pending;
}

export function supabaseProjectUrl(): string {
  return window.VENUS_SUPABASE_CONFIG?.url ?? "https://xfaiafiftivdekhuqwnz.supabase.co";
}

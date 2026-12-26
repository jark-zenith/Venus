// Public browser configuration only. Never place a Supabase service-role or secret key here.
window.VENUS_SUPABASE_CONFIG = Object.freeze({
  url: "https://xfaiafiftivdekhuqwnz.supabase.co",
  publishableKey: "sb_publishable_2u7HnUBZEf4zwUGAcdu0nQ_Vpexy08n"
});

// Account lock policy (applies to every user, owners and staff included):
// - Sessions live in sessionStorage, so closing the tab or browser forgets
//   them and the next visit asks for the password again.
// - After 30 minutes without activity the session is signed out.
window.VENUS_SESSION_POLICY = Object.freeze({ idleMinutes: 30 });

(function forgetRememberedSessions() {
  // Earlier versions kept sessions in localStorage indefinitely. Remove them
  // once so nobody stays signed in from an old visit.
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const key = window.localStorage.key(i);
      if (key && /^sb-.*-auth-token/.test(key)) window.localStorage.removeItem(key);
    }
  } catch (_) {
    // Storage can be unavailable in private browsing.
  }
})();

// Use one Supabase client per page.
window.getVenusSupabaseClient = function getVenusSupabaseClient() {
  if (window.VENUS_SUPABASE_CLIENT) return window.VENUS_SUPABASE_CLIENT;
  const auth = {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,\n    experimental: { passkey: true }
  };
  try {
    auth.storage = window.sessionStorage;
  } catch (_) {
    // Supabase keeps the session in memory if browser storage is unavailable.
  }
  window.VENUS_SUPABASE_CLIENT = window.supabase.createClient(
    window.VENUS_SUPABASE_CONFIG.url,
    window.VENUS_SUPABASE_CONFIG.publishableKey,
    { auth }
  );
  return window.VENUS_SUPABASE_CLIENT;
};

(function venusIdleLock() {
  if (window.VENUS_IDLE_LOCK) return;
  window.VENUS_IDLE_LOCK = true;
  const IDLE_MS = window.VENUS_SESSION_POLICY.idleMinutes * 60 * 1000;
  const KEY = "venus_last_activity";
  let lastWrite = 0;
  let locking = false;

  const read = () => {
    try { return Number(window.sessionStorage.getItem(KEY)) || 0; } catch (_) { return 0; }
  };
  const touch = (force) => {
    const now = Date.now();
    if (!force && now - lastWrite < 15000) return;
    lastWrite = now;
    try { window.sessionStorage.setItem(KEY, String(now)); } catch (_) {}
  };
  // People sitting in a live meeting may not touch the keyboard for a long
  // time; the meeting room itself counts as activity.
  const inMeeting = () => window.location.pathname.indexOf("/host-meeting/meeting") === 0;
  const client = () => {
    if (window.VENUS_SUPABASE_CLIENT) return window.VENUS_SUPABASE_CLIENT;
    return window.supabase && window.supabase.createClient ? window.getVenusSupabaseClient() : null;
  };

  async function lock() {
    const sb = client();
    if (!sb) return;
    locking = true;
    try {
      const { data } = await sb.auth.getSession();
      if (!data.session) return;
      // Revoke this session's refresh token, not the user's other devices.
      await sb.auth.signOut({ scope: "local" });
      const path = window.location.pathname + window.location.search;
      if (/^\/(workspace|admin|account)/.test(window.location.pathname)) {
        window.location.assign("/login?reason=idle&next=" + encodeURIComponent(path));
      }
    } catch (_) {
      // Try again on the next check.
    } finally {
      locking = false;
      touch(true);
    }
  }

  function check() {
    if (locking) return;
    if (inMeeting()) { touch(true); return; }
    const last = read();
    if (!last) { touch(true); return; }
    if (Date.now() - last > IDLE_MS) void lock();
  }

  ["pointerdown", "keydown", "wheel", "touchstart", "scroll"].forEach((type) => {
    window.addEventListener(type, () => {
      if (locking) return;
      // The first touch after a long break must not reset an expired timer.
      const last = read();
      if (last && Date.now() - last > IDLE_MS && !inMeeting()) { check(); return; }
      touch(false);
    }, { passive: true, capture: true });
  });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
  window.addEventListener("pageshow", check);
  window.addEventListener("focus", check);
  window.setInterval(check, 30000);
  // Check before recording activity, so a tab reopened after a long break locks.
  if (window.supabase && window.supabase.createClient) check();
  else window.addEventListener("load", check, { once: true });
})();

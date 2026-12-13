// Public browser configuration only. Never place a Supabase service-role or secret key here.
window.VENUS_SUPABASE_CONFIG = Object.freeze({
  url: "https://xfaiafiftivdekhuqwnz.supabase.co",
  publishableKey: "sb_publishable_2u7HnUBZEf4zwUGAcdu0nQ_Vpexy08n"
});

// Use one Supabase client per page and persist sessions in browser local storage.
// The SDK's default storage key is retained so existing Venus sessions remain usable.
window.getVenusSupabaseClient = function getVenusSupabaseClient() {
  if (window.VENUS_SUPABASE_CLIENT) return window.VENUS_SUPABASE_CLIENT;
  const auth = {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  };
  try {
    auth.storage = window.localStorage;
  } catch (_) {
    // Supabase will use its fallback storage if browser storage is unavailable.
  }
  window.VENUS_SUPABASE_CLIENT = window.supabase.createClient(
    window.VENUS_SUPABASE_CONFIG.url,
    window.VENUS_SUPABASE_CONFIG.publishableKey,
    { auth }
  );
  return window.VENUS_SUPABASE_CLIENT;
};

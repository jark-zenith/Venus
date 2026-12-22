-- OAuth profile completion is only for authenticated Google OAuth sessions.
-- The function validates auth.uid() and the Google provider; remove anonymous
-- execution so the RPC cannot be called by guest meeting sessions.
revoke execute on function public.complete_venus_oauth_profile(text) from anon, public;
grant execute on function public.complete_venus_oauth_profile(text) to authenticated;

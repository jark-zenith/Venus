# Google sign-in setup

**Status (checked 5 Dec 2026):** the Google provider is **enabled** in Supabase Auth, and starting a Google sign-in correctly redirects to Google with your OAuth client and the callback `https://xfaiafiftivdekhuqwnz.supabase.co/auth/v1/callback`. Still to confirm in the dashboards (they cannot be checked from outside): the Supabase **Redirect URLs** allow-list, and the Google consent screen set to **In production** with privacy/terms links.

The front end and database are ready (`signInWithOAuth`, `complete_venus_oauth_profile`). You only need to configure Google and Supabase.

1. **Google Cloud Console** → create a project → *APIs & Services → OAuth consent screen*: External, app name **Venus**, support email, **Authorized domains**: `supabase.co` and your domain, **Privacy policy** and **Terms** links = your `/legal/privacy.html` and `/legal/terms.html`. Scopes: `openid`, `email`, `profile` only. Move to **In production** when ready.
2. *Credentials → Create OAuth client ID → Web application*.
   - Authorized JavaScript origins: `https://your-domain`, `http://localhost:3000`
   - Authorized redirect URI: `https://xfaiafiftivdekhuqwnz.supabase.co/auth/v1/callback`
3. **Supabase Dashboard → Authentication → Providers → Google**: enable, paste Client ID and Client Secret.
4. **Authentication → URL Configuration**: set *Site URL* to your production URL and add redirect URLs for production and `http://localhost:3000/**`.
5. Test: Sign up → choose account type → Continue with Google. The profile is created without an account type, then the site calls `complete_venus_oauth_profile` once.

Notes: never put the Google client secret in the repo. Turn on *Authentication → Attack protection* (CAPTCHA) and leaked-password protection before launch.

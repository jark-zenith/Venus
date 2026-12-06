# Launch checklist

**Legal**
- [ ] Fill every `[bracket]` in `legal/*.html`; have a Kenyan lawyer review.
- [ ] Register as data controller/processor with the ODPC (odpc.go.ke).
- [ ] Decide fees, refund windows and escrow model; confirm payment-licensing position.

**Supabase**
- [ ] Authentication → enable leaked-password protection, set min password length 8+, email confirmation on, CAPTCHA.
- [ ] Add `admin_users` row for yourself; require a strong password and enable MFA on that account.
- [ ] Turn on Point-in-Time Recovery or daily backups; note your region for the Privacy Policy.
- [ ] Custom SMTP (so auth emails come from your domain, not the default rate-limited sender).
- [ ] Run Security and Performance advisors until clean.

**Google / M-Pesa**: follow `docs/GOOGLE_AUTH.md` and `docs/MPESA_DARAJA.md`.

**Hosting**: deploy with `_headers`/`vercel.json`, HTTPS-only, custom domain, replace `[your-domain]` in `robots.txt`, `sitemap.xml`, `security.txt`.

**Monitoring**: Supabase logs alerts for auth failures and Edge Function errors; uptime check on `/`.

**Status notes (5 Dec 2026)**
- Supabase security advisor: only "leaked password protection disabled" (turn on in Authentication → Providers → Email; may need a paid plan) and an intentional "no policy" note on `mpesa_callbacks`.
- Photos are loaded from Unsplash; for production consider downloading them into `assets/img/` (or a CDN you control) and removing the Unsplash domain from the CSP.

**Freelancers, ID documents and quotes (added 6 Dec 2026)**
- [ ] Decide with a lawyer whether freelancers are employees or independent contractors; finish `legal/freelancer-agreement.html` and the Terms (§2). This affects tax, pay and who is liable to clients.
- [ ] You now collect ID documents: confirm lawful basis, retention period and access rules, and register with the ODPC.
- [ ] Add an email alert for new quote requests and reply within the time promised on the page.
- [ ] Add CAPTCHA to the quote form before heavy promotion.
- [ ] Replace the photos' placeholder credits in `docs/CREDITS.md`.

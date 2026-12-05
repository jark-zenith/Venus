# M-Pesa (Safaricom Daraja) integration

Designed and committed, **not deployed** until you add credentials.

## 1. Get credentials
- Create an account at developer.safaricom.co.ke, add an app with **Lipa Na M-Pesa Sandbox** to get the *Consumer Key/Secret*. The sandbox shortcode is `174379` with the public sandbox passkey from the portal.
- For production: complete **Go Live** on the portal, with your Paybill or Till, and obtain the production passkey.

## 2. Set secrets and deploy
```bash
openssl rand -hex 32                       # use as MPESA_CALLBACK_TOKEN
cp .env.example .env.secrets               # fill in, never commit
supabase secrets set --env-file .env.secrets --project-ref xfaiafiftivdekhuqwnz
supabase functions deploy mpesa-stk-push mpesa-callback mpesa-query --project-ref xfaiafiftivdekhuqwnz
```
Callback URL registered in `MPESA_CALLBACK_URL`: `https://xfaiafiftivdekhuqwnz.supabase.co/functions/v1/mpesa-callback` (the function appends/validates `?token=`).

## 3. Call it from the site
```js
const { data: { session } } = await venusSupabase.auth.getSession();
const res = await fetch(`${VENUS_SUPABASE_CONFIG.url}/functions/v1/mpesa-stk-push`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: VENUS_SUPABASE_CONFIG.publishableKey },
  body: JSON.stringify({ contract_id, phone: '0712345678' })
});
```
Poll `payments` (the payer can read their own row) until `status` is `succeeded`, `failed`, `cancelled` or `timeout`.

## Safeguards built in
Amount read from DB; only the contract's client can pay; one in-flight payment per contract; secret callback token; idempotent callback; amount and receipt verified; raw callbacks logged; mismatches go to `audit_log` for manual review.

## Business and legal points to settle
- STK push collects money into **your** Paybill/Till. Holding client money until work is approved (escrow) and paying freelancers out (B2C / B2B API) can have regulatory implications in Kenya (payment service provider rules). Get legal advice before offering escrow.
- Daraja limit: KES 250,000 per transaction (enforced by a DB check).
- Reconcile daily against the M-Pesa statement; use `mpesa-query` for payments stuck in `pending`.

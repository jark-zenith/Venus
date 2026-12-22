# Venus Paystack setup and test-mode status

## Production status — 22 Dec 2026

Venus is in **test mode only**. The existing `PAYSTACK_SECRET_KEY` is configured
as a test key; a safe unsigned webhook probe was rejected as `401 Invalid
signature` rather than `503 Paystack test mode is not configured`. Secret
values are not displayed or stored in this document.

- `VENUS_PUBLIC_URL=https://venuswork.co.ke` is configured for meeting
  callbacks. Render's assigned `.onrender.com` subdomain is disabled; the
  verified `www.venuswork.co.ke` hostname redirects to the canonical
  `venuswork.co.ke` host.
- `MOVIE_SHOP_TEST_SALES_ENABLED=true` is configured. Checkout accepts only
  published `is_test_only=true` catalogue entries, writes `test_mode=true`
  orders and keeps fulfilment blocked. Production/live sales remain disabled.
- Eight published test-only Movie Shop products are available.
- The separate `PAYSTACK_TEST_SECRET_KEY` variable is not present; the
  application safely falls back to `PAYSTACK_SECRET_KEY` only when it begins
  with `sk_test_`.
- `PAYSTACK_WEBHOOK_SECRET` is **not yet configured**. The legacy
  `x-paystack-signature` verification path can use the test API key, but the
  current `Paystack-Signature` header should be paired with the webhook
  signing secret from the Paystack dashboard. Add that secret directly in
  Supabase; do not paste it into chat.
- A real test-card checkout has not yet been completed end-to-end. Host Meeting
  also needs the merchant's USD test-checkout eligibility confirmed.

## Payment flows

A customer first submits a free quote request. Venus reviews the request, sends
a written quote, and changes the request status to Won only after the customer
accepts it. An administrator then creates a service quote in the Venus admin
dashboard.

The database creates three KES installments from the accepted quote total:

1. **40% deposit** — due before project work begins.
2. **40% completion payment** — unlocked by an administrator when the agreed
   project is completed.
3. **20% handover payment** — unlocked by an administrator after the client
   has received the service.

Amounts are calculated from the accepted quote total and stored as fixed KES
amounts. The final installment absorbs rounding differences so the three
amounts add up exactly to the quote total. Each installment must meet Paystack's
KES 3 minimum. USD and FX values are informational snapshots only.

Movie Shop test purchases use KES and are never fulfillable. Host Meeting uses
USD at the current price of **$5/hour**; prepaid rooms are not created until
Paystack verification confirms the exact reference, amount and currency.
Metered meetings are invoiced when the host ends the meeting.

Marketplace contract payments and the existing M-Pesa functions are separate.

## Deployed Supabase functions

- `service-quote-create-link` — administrator-only tokenized payment-link
  creation; pending payment verification requires the test key.
- `service-quote-customer-link` — customer quotation-installment link flow;
  pending payment verification requires the test key.
- `service-quote-checkout` and `service-quote-verify` — initialize and verify
  KES quotation payments in test mode.
- `movie-shop-checkout` and `movie-shop-verify` — test-only Movie Shop
  checkout and verification.
- `host-meeting` — prepaid/metered Host Meeting checkout and verification.
- `host-meeting-paystack-webhook` — deployed as a dedicated handler, but it is
  **not** the Paystack dashboard webhook URL.
- `paystack-webhook` — the **single central webhook** for Movie Shop,
  quotations and Host Meeting. It routes references by prefix:
  - `VENUSM-` — Movie Shop;
  - `VENUSQ-` — quotation instalments;
  - `VENUSHM-` — Host Meeting.

The central webhook verifies the signature, re-verifies successful
transactions with Paystack and updates records idempotently. Amount, currency
or reference mismatches are moved to `review_required`, never silently marked
paid.

## One Paystack webhook URL

Paystack uses one webhook URL for a merchant integration. Keep all Venus
payment types on this endpoint:

`https://xfaiafiftivdekhuqwnz.supabase.co/functions/v1/paystack-webhook`

Do **not** replace it with
`https://xfaiafiftivdekhuqwnz.supabase.co/functions/v1/host-meeting-paystack-webhook`;
doing so would stop Movie Shop and quotation webhook events from reaching the
central handler.

## Required Supabase secrets

Set and manage these in the Venus Supabase project. Never commit them to
GitHub or paste them into a chat.

- `PAYSTACK_SECRET_KEY` — currently configured as the test key
  (`sk_test_...`). Keep it test-only.
- `PAYSTACK_TEST_SECRET_KEY` — optional dedicated test-key override. If
  configured, it must also be an `sk_test_...` key.
- `PAYSTACK_WEBHOOK_SECRET` — **still required for the current
  `Paystack-Signature` format**. Generate it in Paystack Dashboard → Developers
  → API configuration → Webhook signing secret, then store it in Supabase
  Edge Function secrets. Do not send it to ChatGPT.
- `MOVIE_SHOP_TEST_SALES_ENABLED=true` — configured; opens test-only Movie
  Shop sales, not live sales.
- `VENUS_PUBLIC_URL=https://venuswork.co.ke` — configured for Host Meeting
  callback URLs.
- `SITE_ORIGIN` — optional; the shared payment helper defaults to
  `https://venuswork.co.ke`.

Supabase supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY` /
`SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to deployed Edge
Functions. The service-role key must never be exposed to the browser.

## Test procedure

1. Confirm the Paystack dashboard is in test mode and the single webhook URL
   above is registered.
2. Add `PAYSTACK_WEBHOOK_SECRET` in Supabase and confirm it belongs to the
   same test-mode integration as `PAYSTACK_SECRET_KEY`.
3. Test a complete 40% / 40% / 20% quotation sequence with test transactions.
   Confirm reference, amount and currency verification and webhook retries.
4. Test a published test-only Movie Shop product. Confirm the order is marked
   test mode and cannot be fulfilled.
5. Test a prepaid Host Meeting payment and verify the meeting is created only
   after Paystack confirms the payment. Confirm USD is accepted by the test
   merchant account.
6. Do not switch to live credentials or enable live collections without a
   separate owner-approved go-live change.

Paystack expects transaction amounts in the smallest currency unit. For KES,
Venus sends the KES amount multiplied by 100. Host Meeting sends USD amounts in
the smallest USD unit.

## Settlement account

Paystack settlement destination is configured in the Paystack merchant
dashboard, not in the Venus website. The owner's preferred destination is KCB
Bank, with M-Pesa as a fallback if the merchant account supports it. Verify
the actual options and account-name requirements in the merchant dashboard.
Do not store bank account numbers, M-Pesa PINs, or payout credentials in Venus.

## Not enabled

- No live payment collection is enabled.
- No payout bank or M-Pesa destination is configured.
- No customer is charged automatically when submitting a quote request.
- Movie Shop test orders remain non-fulfillable.

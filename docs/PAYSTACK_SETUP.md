# Venus Paystack connection checklist

This repository contains the Venus Digital Solutions quote-payment integration. The integration is intentionally inactive until the owner configures Paystack credentials and webhook settings in the Venus Supabase project.

## Payment flow

A customer first submits a free quote request. Venus reviews the request, sends a written quote, and changes the request status to Won only after the customer accepts it. An administrator then creates a service quote in the Venus admin dashboard.

The database creates three KES installments from the accepted quote total:

1. **40% deposit** — due before project work begins.
2. **40% completion payment** — unlocked by an administrator when the agreed project is completed.
3. **20% handover payment** — unlocked by an administrator after the client has received the service.

Amounts are calculated from the accepted quote total and stored as fixed KES amounts. The final installment absorbs rounding differences so the three amounts add up exactly to the quote total. Each installment must meet Paystack's KES 3 minimum. USD and FX values are informational snapshots only; if the exchange-rate source is unavailable, Venus can still create and collect a KES quote.

Marketplace contract payments and the existing M-Pesa functions are separate and are not changed by this integration.

## Supabase functions

- service-quote-create-link — authenticated administrator-only tokenized payment-link creation.
- service-quote-checkout — validates a time-limited payment token and initializes a KES Paystack transaction.
- service-quote-verify — verifies the exact reference, amount and currency before recording payment.
- paystack-webhook — verifies Paystack webhook signatures, re-verifies the transaction with Paystack, and records the payment idempotently.

The webhook accepts the current Paystack-Signature header using the webhook signing secret and the legacy x-paystack-signature header using the Paystack secret key. If Paystack reports a successful transaction with an amount or currency mismatch, Venus places the installment in review_required and blocks automatic retries. An administrator must reconcile the transaction in Paystack before explicitly clearing the review state.

## Required Supabase function secrets

Set these in the VenusWork Supabase project. Never commit them to GitHub or paste them into a chat. Paystack test and live modes use separate API keys and separate webhook signing secrets; the two values configured in Supabase must always belong to the same mode.

- PAYSTACK_TEST_SECRET_KEY — dedicated Paystack test secret key (must start with `sk_test_`). Required for all Venus Paystack test checkouts.\n- PAYSTACK_SECRET_KEY — retain the matching test key during testing for older integrations; never set this to a live key until the owner approves go-live.
- PAYSTACK_WEBHOOK_SECRET — Paystack webhook signing secret (starts with whsec_). The legacy signature fallback is retained while the new signing secret is being configured.
- SITE_ORIGIN — canonical Venus website origin, normally https://venuswork.co.ke.

Supabase supplies SUPABASE_URL, SUPABASE_ANON_KEY / SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SERVICE_ROLE_KEY to deployed Edge Functions. The service-role key must never be exposed to the browser.

## Paystack Dashboard setup

After the owner connects and verifies the Paystack merchant account:

1. Start with test mode and configure KES as the checkout currency. Host Meeting uses USD and must be confirmed separately for this merchant.
2. Set the webhook URL to:

   https://xfaiafiftivdekhuqwnz.supabase.co/functions/v1/paystack-webhook

3. Generate a webhook signing secret under Paystack Dashboard → Developers → API configuration → Webhook signing secret. Store it in Supabase as PAYSTACK_WEBHOOK_SECRET.
4. Store the test secret key in Supabase as PAYSTACK_TEST_SECRET_KEY. Keep PAYSTACK_SECRET_KEY on the same test key while testing older integrations, and pair PAYSTACK_WEBHOOK_SECRET with the test webhook.\n5. To test Movie Shop checkout, set MOVIE_SHOP_TEST_SALES_ENABLED=true. Only catalogue entries flagged is_test_only=true are accepted; their orders remain non-fulfillable. Keep MOVIE_SHOP_SALES_ENABLED unset/false.
6. Test a complete 40% / 40% / 20% sequence with test transactions. Confirm that each transaction is verified by reference, amount and currency and that webhook retries do not create duplicate payments.
7. Only after successful test verification should the owner decide whether to add live credentials and activate live collections. When switching, replace both PAYSTACK_SECRET_KEY and PAYSTACK_WEBHOOK_SECRET with the matching live-mode values.

Paystack expects transaction amounts in the smallest currency unit. For KES, Venus sends the KES amount multiplied by 100. The current KES minimum is KSh 3 per transaction.

## Settlement account

Paystack settlement destination is configured in the Paystack merchant dashboard, not in the Venus website. The owner's preferred destination is KCB Bank, with M-Pesa as a fallback if the merchant account supports it. Verify the actual options and account-name requirements in the merchant dashboard. Do not store bank account numbers, M-Pesa PINs, or payout credentials in Venus.

## Not done by this repository change

- No Paystack credentials are stored.
- No live payment is activated.
- No payout bank or M-Pesa destination is configured.
- No customer is charged automatically when submitting a quote request.

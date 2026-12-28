# Venus M-Pesa (Safaricom Daraja) integration

## Production configuration

Venus uses Daraja **Lipa Na M-PESA Online (STK Push)** with the approved Buy Goods Till. Production requests must use:

- `MPESA_ENV=production`
- `MPESA_TRANSACTION_TYPE=CustomerBuyGoodsOnline`
- `MPESA_SHORTCODE`: the approved Buy Goods Till number
- `MPESA_PARTYB`: the same approved Till number
- `MPESA_CONSUMER_KEY` and `MPESA_CONSUMER_SECRET`
- `MPESA_PASSKEY`
- `MPESA_CALLBACK_URL`: `https://xfaiafiftivdekhuqwnz.supabase.co/functions/v1/mpesa-callback`
- `MPESA_CALLBACK_TOKEN`: private callback authentication token

All values are stored as Supabase Edge Function secrets. Never commit them, expose them in browser code, or paste them into logs or support tickets. The callback endpoint validates the token before processing a callback.

## Provider controls

`public.payment_provider_settings` stores the independent `paystack` and `mpesa` enable switches. Both are initially enabled. The owner-only **Admin → Integrations → Payment provider controls** panel reports whether each provider is configured and live, and can pause or re-enable either provider without deleting its credentials.

Disabling a provider blocks new payment attempts through that provider. It does not delete existing payment records or prevent reconciliation of payments already initiated.

## Supported payment flows

| Venus workflow | M-Pesa support | Amount source |
| --- | --- | --- |
| Prepaid meeting hosting | STK Push | Server-calculated USD hours × $5/hour, converted to KES at initiation |
| Metered meeting hosting | STK Push when host ends the meeting | Server-calculated duration at $5/hour, converted to KES at initiation |
| Accepted service-quote milestones | STK Push alongside Paystack | Accepted installment amount stored in Venus, in KES |
| Existing contract payments | STK Push | Contract/payment amount stored in Venus, in KES |
| Movie Shop | Not enabled for real sales | Sales remain blocked until each title's distribution rights and sale terms are confirmed |
| Electronics Shop | Not enabled for checkout | The catalogue remains quotation-based until stock, final price and order checkout are confirmed |

Paystack remains a separate provider. Its existing checkout and verification paths are retained. The customer or host can choose a provider only where the relevant checkout supports that choice. Metered meeting settlement defaults to Paystack unless the host selects M-Pesa when ending the meeting.

## Meeting currency conversion

The meeting rate remains **USD 5 per hour**. M-Pesa requires KES, so Venus fetches the latest published USD/KES reference rate from Frankfurter v2 (`/v2/rates?base=USD&quotes=KES`) when the payment is initiated, rounds the KES amount up to a whole shilling, and stores the FX rate and rate date with the payment intent. A missing or invalid rate blocks the payment request; the system does not guess or silently use a stale hard-coded rate.

## Payment lifecycle and safeguards

1. The server verifies the customer/host and reads the payable amount from Venus records. The browser cannot set the amount.
2. The server checks that M-Pesa is enabled and the production Buy Goods configuration is complete.
3. Venus creates or claims a pending payment attempt, then sends the STK Push to the supplied Kenyan phone number.
4. The callback validates its private token, matches the `CheckoutRequestID`, checks the callback amount against the stored KES amount, and requires a receipt number before marking the business payment paid.
5. Duplicate callbacks are idempotent. Amount/receipt mismatches are marked for manual review; they are not marked paid.
6. The owner/finance reconciliation function can query a pending STK request by its Venus payment record ID across contracts, service quotes and meetings.

Safaricom STK field limits are enforced: the single-transaction ceiling is KSh 250,000, `AccountReference` is at most 12 characters, and `TransactionDesc` is at most 13 characters. Service-quote installments above the single-transaction ceiling must use another approved payment arrangement; Venus does not split or alter an accepted installment automatically.

## Adding M-Pesa to a future payable workflow

A new service or product should not implement its own browser-side payment logic. Follow the existing server-side provider pattern:

- Create a domain-specific order/payment attempt and calculate the final amount from trusted database records.
- Check `payment_provider_settings` before offering a provider.
- For M-Pesa, normalize and validate the Kenyan phone number, enforce the transaction ceiling, and use the shared Daraja helpers and configured callback URL/token.
- Store the `CheckoutRequestID`, provider, expected amount and minimal phone metadata needed for reconciliation.
- Add callback routing that validates the amount and receipt before updating that domain's order/payment status.
- Keep enquiry-only products and rights-restricted content non-payable until their commercial prerequisites are satisfied.

Do not accept a price, currency conversion rate, Till number, transaction type or callback token from the browser.

## Edge Function JWT settings

The deployment must preserve the settings in `supabase/config.toml`:

- `verify_jwt=true`: `host-meeting`, `payment-provider-admin`
- `verify_jwt=false` with application-level authentication/token validation: `mpesa-stk-push`, `mpesa-callback`, `mpesa-query`, `service-quote-checkout`, `service-quote-verify`

The Safaricom callback cannot present a Supabase user JWT; it is protected by the private callback token instead.

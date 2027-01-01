import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const terms = readFileSync(new URL("./legal/terms.html", import.meta.url), "utf8");
const refunds = readFileSync(new URL("./legal/refunds.html", import.meta.url), "utf8");
const privacy = readFileSync(new URL("./legal/privacy.html", import.meta.url), "utf8");
const trust = readFileSync(new URL("./pages/trust-and-safety.html", import.meta.url), "utf8");
const quotePayment = readFileSync(new URL("./pages/quote-payment.html", import.meta.url), "utf8");
const homepage = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const digitalSolutions = readFileSync(new URL("./pages/digital-solutions.html", import.meta.url), "utf8");
const comparePage = readFileSync(new URL("../features/storefront/ComparePage.tsx", import.meta.url), "utf8");
const orderProcess = readFileSync(new URL("../components/commerce/OrderProcess.tsx", import.meta.url), "utf8");
const quotePaymentScript = readFileSync(new URL("../../assets/js/quote-payment.js", import.meta.url), "utf8");
const quoteFormScript = readFileSync(new URL("../../assets/js/solutions.js", import.meta.url), "utf8");
const checkout = readFileSync(new URL("../../supabase/functions/service-quote-checkout/index.ts", import.meta.url), "utf8");

const paymentLinkCopy = /pay through the M-Pesa payment link Venus sends with your quote \(40\/40\/20\)/i;

test("legal and quote payment pages describe the working M-Pesa link flow", () => {
  for (const page of [terms, refunds, privacy, trust, quotePayment]) {
    assert.match(page, /M-Pesa/);
    assert.doesNotMatch(page, /not currently operational|in-app M-Pesa payment integration is not operational|M-Pesa integration is under development|Choose Paystack or M-Pesa/);
  }
  assert.match(terms, /Last updated 31 December 2026/);
  assert.match(refunds, /Last updated 31 December 2026/);
  assert.match(privacy, /Last updated 31 December 2026/);
  assert.match(terms, /40% deposit, 40% on completion and 20% at handover/);
  assert.match(refunds, /Paystack is disabled for new payments/);
  assert.match(privacy, /Safaricom processes M-Pesa payments/);
  assert.match(quotePayment, /Paystack is not used for new payments/);
});

test("customer-facing service pages use the M-Pesa payment-link wording", () => {
  for (const page of [homepage, digitalSolutions, comparePage, orderProcess, quotePayment]) {
    assert.match(page, paymentLinkCopy);
    assert.doesNotMatch(page, /through Paystack|agreed payment method and instructions/);
  }
});

test("quote form validates required fields and inserts into quote_requests", () => {
  assert.match(quoteFormScript, /from\('quote_requests'\)\.insert\(row\)/);
  assert.match(quoteFormScript, /Describe the project in at least 20 characters/);
  assert.match(quoteFormScript, /Enter a valid email address/);
  assert.match(quoteFormScript, /Thank you! Your request was received/);
  assert.match(quoteFormScript, /could not send your request/);
});

test("payment link page inspects expiry, the M-Pesa limit, and failed STK attempts", () => {
  assert.match(checkout, /body\.inspect === true/);
  assert.match(checkout, /payment_link_expired/);
  assert.match(checkout, /mpesa_transaction_limit_exceeded/);
  assert.match(quotePaymentScript, /inspect: true/);
  assert.match(quotePaymentScript, /This payment link has expired/);
  assert.match(quotePaymentScript, /KES 250,000 M-Pesa limit/);
  assert.match(quotePaymentScript, /cannot be paid by STK in one go/);
  assert.match(quotePaymentScript, /Venus will contact you to arrange payment/);
  assert.doesNotMatch(quotePaymentScript, /split payment links|approved split/);
  assert.doesNotMatch(checkout, /split payment links|approved split/);
  assert.match(quotePaymentScript, /cancelled or not completed/);
  assert.match(quotePaymentScript, /Try M-Pesa again/);
});

test("quote form never falls back to a GET submit that puts details in the URL", () => {
  assert.match(digitalSolutions, /id="quote-form" method="post"/);
  assert.match(quoteFormScript, /f\.method='post'/);
  assert.match(quoteFormScript, /removeAttribute\('action'\)/);
  assert.match(quoteFormScript, /e\.preventDefault\(\)/);
  assert.match(quoteFormScript, /WhatsApp/);
});

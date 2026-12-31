import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const terms = readFileSync(new URL("./legal/terms.html", import.meta.url), "utf8");
const refunds = readFileSync(new URL("./legal/refunds.html", import.meta.url), "utf8");
const privacy = readFileSync(new URL("./legal/privacy.html", import.meta.url), "utf8");
const trust = readFileSync(new URL("./pages/trust-and-safety.html", import.meta.url), "utf8");
const quotePayment = readFileSync(new URL("./pages/quote-payment.html", import.meta.url), "utf8");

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

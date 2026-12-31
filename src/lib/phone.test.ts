import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeKenyanPhone, phoneConfirmed } from "./phone.ts";

describe("Kenyan phone numbers", () => {
  it("normalises the forms people type to E.164", () => {
    assert.equal(normalizeKenyanPhone("0712 345 678"), "+254712345678");
    assert.equal(normalizeKenyanPhone("0112345678"), "+254112345678");
    assert.equal(normalizeKenyanPhone("254712345678"), "+254712345678");
    assert.equal(normalizeKenyanPhone("+254 112 345 678"), "+254112345678");
    assert.equal(normalizeKenyanPhone("712345678"), "+254712345678");
  });

  it("rejects numbers that are not Kenyan mobiles", () => {
    for (const value of ["", "12345", "0201234567", "+1 555 0100", "254812345678", "0812345678"]) {
      assert.equal(normalizeKenyanPhone(value), null, value);
    }
  });

  it("treats a phone as verified only after Auth confirms it", () => {
    assert.equal(phoneConfirmed({ phone: "+254712345678", phone_confirmed_at: "2027-01-01" }), true);
    assert.equal(phoneConfirmed({ phone: "+254712345678", phone_confirmed_at: null }), false);
    assert.equal(phoneConfirmed({ phone: null, phone_confirmed_at: "2027-01-01" }), false);
  });
});

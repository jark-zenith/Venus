import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { hasAal2 } from "../functions/_shared/jwt-aal.js";

function requestWithClaims(claims) {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return new Request("https://venuswork.co.ke/functions/v1/admin", {
    headers: { authorization: `Bearer eyJhbGciOiJub25lIn0.${payload}.test-signature` },
  });
}

describe("Edge Function admin assurance guard", () => {
  it("accepts only an AAL2 claim after the caller has verified the token", () => {
    assert.equal(hasAal2(requestWithClaims({ sub: "user-id", role: "authenticated", aal: "aal2" })), true);
  });

  it("rejects password-only AAL1 sessions", () => {
    assert.equal(hasAal2(requestWithClaims({ sub: "user-id", role: "authenticated", aal: "aal1" })), false);
  });

  it("rejects missing, malformed and non-bearer tokens", () => {
    assert.equal(hasAal2(new Request("https://venuswork.co.ke/functions/v1/admin")), false);
    assert.equal(hasAal2(new Request("https://venuswork.co.ke/functions/v1/admin", { headers: { authorization: "Bearer invalid" } })), false);
    assert.equal(hasAal2(new Request("https://venuswork.co.ke/functions/v1/admin", { headers: { authorization: "Basic token" } })), false);
  });
});

import assert from "node:assert/strict";
import test from "node:test";
import { buildIssueReportPayload } from "./reportIssue.ts";

test("builds a support-inbox report with a clean page path", () => {
  const payload = buildIssueReportPayload(
    "Payment or checkout",
    "The checkout button stays disabled after I select a package.",
    "/checkout?order=private#payment",
  );

  assert.equal(payload.sourcePath, "/checkout");
  assert.match(payload.message, /\[Platform issue report\]/);
  assert.match(payload.message, /Category: Payment or checkout/);
  assert.match(payload.message, /Page: \/checkout/);
  assert.match(payload.message, /checkout button stays disabled/);
});

test("rejects report content that would exceed the visitor message limit", () => {
  assert.throws(
    () => buildIssueReportPayload("Bug or broken feature", "x".repeat(2900), "/"),
    /too long/i,
  );
});

test("normalizes a missing or non-site path to the root path", () => {
  const payload = buildIssueReportPayload("Something else", "A problem happened on the page.", "https://example.com/");
  assert.equal(payload.sourcePath, "/");
  assert.match(payload.message, /Page: \/\n/);
});

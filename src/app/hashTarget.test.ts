import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hashTargetId } from "./hashTarget.ts";

describe("hash target", () => {
  it("decodes a normal section hash", () => {
    assert.equal(hashTargetId("#electronics"), "electronics");
    assert.equal(hashTargetId("#shop%20tech"), "shop tech");
  });

  it("keeps a malformed hash instead of throwing", () => {
    assert.equal(hashTargetId("#%E0%A4%A"), "%E0%A4%A");
    assert.equal(hashTargetId("#"), null);
  });
});

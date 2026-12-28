import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getCachedPublicData, invalidatePublicDataCache } from "./public-cache.ts";

describe("public data cache", () => {
  it("coalesces concurrent requests and reuses successful public data", async () => {
    const key = `test-concurrent-${Date.now()}`;
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      await Promise.resolve();
      return [{ id: "public-service" }];
    };
    const [first, second] = await Promise.all([
      getCachedPublicData(key, fetcher),
      getCachedPublicData(key, fetcher),
    ]);
    const third = await getCachedPublicData(key, fetcher);
    assert.equal(calls, 1);
    assert.deepEqual(first, second);
    assert.deepEqual(second, third);
    invalidatePublicDataCache(key);
  });

  it("does not cache failed requests", async () => {
    const key = `test-failure-${Date.now()}`;
    let calls = 0;
    await assert.rejects(getCachedPublicData(key, async () => {
      calls += 1;
      throw new Error("temporary failure");
    }));
    const value = await getCachedPublicData(key, async () => {
      calls += 1;
      return ["fresh"];
    });
    assert.equal(calls, 2);
    assert.deepEqual(value, ["fresh"]);
    invalidatePublicDataCache(key);
  });
});

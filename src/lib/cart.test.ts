// Regression tests for the browser request basket schema and totals.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cartTotals, parseCart, type CartItem } from "./cart.ts";

const monthlyItem: CartItem = {
  id: "cart-item-1",
  serviceKey: "website",
  serviceTitle: "Website design",
  serviceIcon: "globe",
  packageName: "Growth",
  priceKes: 45000,
  billingCadence: "monthly",
  requirements: "A responsive company website with booking and contact forms.",
  timeline: "1-month",
};

describe("request basket storage", () => {
  it("parses the non-sensitive billing cadence field and calculates totals", () => {
    const items = parseCart(JSON.stringify([monthlyItem]));
    assert.equal(items.length, 1);
    assert.equal(items[0].billingCadence, "monthly");
    assert.deepEqual(cartTotals(items), { count: 1, oneTimeKes: 0, monthlyKes: 45000 });
  });

  it("rejects the old persisted schema after the basket version changes", () => {
    const legacy = { ...monthlyItem, billingCadence: undefined, billingPeriod: "monthly" };
    assert.deepEqual(parseCart(JSON.stringify([legacy])), []);
  });
});

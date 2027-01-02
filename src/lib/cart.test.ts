// Regression tests for the browser request basket schema and catalogue-derived billing.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cartTotals, parseCart, refreshCartItems, serializeCart, validateCart, type CartItem } from "./cart.ts";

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
  it("does not persist billing cadence or billing period", () => {
    const serialized = serializeCart([monthlyItem]);
    const stored = JSON.parse(serialized)[0] as Record<string, unknown>;
    assert.equal(Object.hasOwn(stored, "billingCadence"), false);
    assert.equal(Object.hasOwn(stored, "billingPeriod"), false);

    const items = parseCart(serialized);
    assert.equal(items.length, 1);
    assert.equal(items[0].billingCadence, null);
    assert.deepEqual(cartTotals(items), { count: 1, oneTimeKes: 0, monthlyKes: 0 });
  });

  it("derives billing cadence and totals from the live catalogue", () => {
    const items = parseCart(serializeCart([monthlyItem]));
    const hydrated = refreshCartItems(items, [{
      key: "website",
      title: "Website design",
      icon: "globe",
      billingCadence: "monthly",
      packages: [{ name: "Growth", priceKes: 45000 }],
    }]);

    assert.equal(hydrated[0].billingCadence, "monthly");
    assert.deepEqual(cartTotals(hydrated), { count: 1, oneTimeKes: 0, monthlyKes: 45000 });
  });

  it("drops billing metadata from legacy browser basket records", () => {
    const legacy = { ...monthlyItem, billingCadence: "monthly", billingPeriod: "monthly" };
    const items = parseCart(JSON.stringify([legacy]));
    assert.equal(items.length, 1);
    assert.equal(items[0].billingCadence, null);
  });
});

describe("cart requirement checks", () => {
  it("flags short requirements so Continue can show the error on click", () => {
    const problems = validateCart([{ ...monthlyItem, requirements: "Too short" }]);
    assert.equal(problems[monthlyItem.id], "Describe what you need in at least 20 characters.");
  });

  it("accepts requirements that meet the minimum length", () => {
    assert.deepEqual(validateCart([monthlyItem]), {});
  });
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { allocateWalletBalances, DEFAULT_WALLET_ALLOCATION, getWalletWealthTier } from "./wallet-wealth.ts";

test("wealth card changes colour at each ten-dollar milestone below fifty", () => {
  assert.equal(getWalletWealthTier(0).id, "frost");
  assert.equal(getWalletWealthTier(9.99).id, "frost");
  assert.equal(getWalletWealthTier(10).id, "aqua");
  assert.equal(getWalletWealthTier(20).id, "sapphire");
  assert.equal(getWalletWealthTier(30).id, "amethyst");
  assert.equal(getWalletWealthTier(40).id, "rose");
  assert.equal(getWalletWealthTier(50).id, "champagne");
});

test("permanent wealth levels unlock at the agreed thresholds", () => {
  assert.equal(getWalletWealthTier(100).id, "blue");
  assert.equal(getWalletWealthTier(1_000).id, "ruby");
  assert.equal(getWalletWealthTier(10_000).id, "bronze");
  assert.equal(getWalletWealthTier(100_000).id, "silver");
  assert.equal(getWalletWealthTier(1_000_000).id, "gold");
  assert.equal(getWalletWealthTier(1_000_000_000).id, "diamond");
});

test("five wallet allocations total the source net earnings to the cent", () => {
  const balances = allocateWalletBalances(123.45, DEFAULT_WALLET_ALLOCATION);
  assert.equal(Object.values(balances).reduce((sum, value) => sum + value, 0), 123.45);
  assert.deepEqual(balances, { main: 24.69, reserve: 30.86, operations: 37.04, investment: 18.52, tax: 12.34 });
});

test("wallet allocation preserves negative net positions for accounting", () => {
  const balances = allocateWalletBalances(-10, DEFAULT_WALLET_ALLOCATION);
  assert.equal(Object.values(balances).reduce((sum, value) => sum + value, 0), -10);
});

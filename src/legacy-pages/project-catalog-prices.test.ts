import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const catalog = readFileSync(new URL("./pages/project-catalog.html", import.meta.url), "utf8");

const corePrices = [
  ["Focused landing page", "KES 15,000"],
  ["Focused portal or dashboard", "KES 60,000"],
  ["Simple app experience", "KES 100,000"],
  ["Essential online store", "KES 35,000"],
  ["Focused page or flow", "KES 15,000"],
  ["Logo direction", "KES 5,000"],
  ["Focused chatbot or workflow", "KES 20,000"],
  ["Focused channel support", "KES 8,000"],
  ["Initial setup and launch", "KES 10,000"],
  ["Focused security review", "KES 10,000"],
  ["Focused setup or support", "KES 3,000"],
] as const;

const previousCorePrices = [
  "KES 45,000",
  "KES 150,000</strong><small>Focused portal or dashboard",
  "KES 250,000</strong><small>Simple app experience",
  "KES 120,000</strong><small>Essential online store",
  "KES 40,000",
  "KES 25,000</strong><small>Logo direction",
  "KES 80,000</strong><small>Focused chatbot or workflow",
  "KES 35,000</strong><small>Focused channel support",
  "KES 50,000</strong><small>Initial setup and launch",
  "KES 60,000</strong><small>Focused security review",
  "KES 25,000</strong><small>Focused setup or support",
];

test("project catalog fallback shows the current Core starting prices", () => {
  for (const [scope, price] of corePrices) {
    assert.match(catalog, new RegExp(`<strong>${price}</strong><small>${scope}</small>`));
  }
  for (const previous of previousCorePrices) {
    assert.equal(catalog.includes(previous), false, `old starting price still present: ${previous}`);
  }
});

test("project catalog fallback keeps Growth and Advanced package prices", () => {
  assert.match(catalog, /<strong>KES 120,000<\/strong><small>Multi-page business site<\/small>/);
  assert.match(catalog, /<strong>KES 250,000<\/strong><small>Custom, feature-rich site<\/small>/);
  assert.match(catalog, /<strong>KES 400,000<\/strong><small>Multi-workflow web app<\/small>/);
  assert.match(catalog, /<strong>KES 650,000<\/strong><small>Accounts and integrations<\/small>/);
  assert.match(catalog, /<strong>KES 75,000<\/strong><small>Ongoing multi-activity plan<\/small>/);
  assert.match(catalog, /<strong>KES 80,000<\/strong><small>Broader office setup<\/small>/);
});

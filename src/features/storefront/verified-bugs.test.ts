import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const cartPage = readFileSync(new URL("./CartPage.tsx", import.meta.url), "utf8");
const shopPage = readFileSync(new URL("./ShopPage.tsx", import.meta.url), "utf8");
const data = readFileSync(new URL("./data.ts", import.meta.url), "utf8");
const header = readFileSync(new URL("../../components/layout/SiteHeader.tsx", import.meta.url), "utf8");
const login = readFileSync(new URL("../auth/LoginPage.tsx", import.meta.url), "utf8");
const jobSubmit = readFileSync(new URL("../workspace/JobSubmitPage.tsx", import.meta.url), "utf8");

describe("verified storefront and form bugs", () => {
  it("keeps cart Continue enabled and shows field errors on click", () => {
    assert.match(cartPage, /disabled=\{!pricingReady\}/);
    assert.doesNotMatch(cartPage, /disabled=\{!pricingReady \|\| blockingIds\.length > 0\}/);
    assert.match(cartPage, /setAttempted\(true\)/);
    assert.match(cartPage, /querySelector\("textarea"\)/);
  });

  it("uses plain public movie poster URLs and a shop card fallback", () => {
    assert.match(data, /getPublicUrl\(posterPath\)\.data\.publicUrl/);
    assert.doesNotMatch(data, /transform:\s*\{\s*width:\s*360/);
    assert.match(shopPage, /onError=\{\(\) => setPosterFailed\(true\)\}/);
  });

  it("counts device quantities in the cart badge", () => {
    assert.match(header, /purchaseItems\.reduce\(\(sum, item\) => sum \+ item\.quantity, 0\)/);
  });

  it("tells visitors to sign in each time Venus is opened", () => {
    assert.match(login, /keeps your session in this browser tab and signs you out after 30 minutes of inactivity/);
    assert.doesNotMatch(login, /return without signing in each time/);
  });

  it("uses the Nairobi date and trims job titles before submit", () => {
    assert.match(jobSubmit, /min=\{jobDeadlineMin\(\)\}/);
    assert.match(jobSubmit, /jobTitleError\(title\)/);
    assert.doesNotMatch(jobSubmit, /toISOString\(\)\.slice\(0,\s*10\)/);
  });
});

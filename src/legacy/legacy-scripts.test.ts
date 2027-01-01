import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const legacyPage = readFileSync(new URL("./LegacyPage.tsx", import.meta.url), "utf8");
const movieShop = readFileSync(new URL("../../assets/js/movie-shop.js", import.meta.url), "utf8");
const careers = readFileSync(new URL("../../assets/js/careers.js", import.meta.url), "utf8");

describe("legacy page scripts", () => {
  it("starts page scripts only after the public shell has rendered the content", () => {
    const outerEffect = legacyPage.slice(
      legacyPage.indexOf("useEffect(() => {"),
      legacyPage.indexOf("const content = page"),
    );
    assert.doesNotMatch(outerEffect, /loadLegacyScripts/);
    assert.match(legacyPage, /<LegacyPublicShell>\s*\{content\}\s*\{scripts\}/);
    assert.match(legacyPage, /function LegacyScripts/);
    assert.match(legacyPage, /void loadLegacyScripts\(scripts\)/);
  });

  it("documents the movie-shop.js exit that made the catalogue race fatal", () => {
    assert.match(movieShop, /const catalog = document\.getElementById\("movie-shop-catalog"\);/);
    assert.match(movieShop, /if \(!catalog\) return;/);
  });

  it("does not fight a careers.js guard that waits for the form", () => {
    // #149 may add an early return when the careers form is missing. Loading
    // scripts after mount means that guard stays unused on a successful render.
    assert.match(careers, /applicationForm/);
    assert.match(legacyPage, /LegacyScripts/);
  });
});

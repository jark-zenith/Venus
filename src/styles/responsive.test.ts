import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("./app.css", import.meta.url), "utf8");
const hero = readFileSync(new URL("../features/storefront/ShowcaseHero.tsx", import.meta.url), "utf8");
const header = readFileSync(new URL("../components/layout/SiteHeader.tsx", import.meta.url), "utf8");
const auth = readFileSync(new URL("../features/auth/shared.tsx", import.meta.url), "utf8");

test("responsive safeguards cover narrow, tablet and desktop viewports", () => {
  assert.match(css, /min-width:\s*320px/);
  assert.match(css, /@media\s*\(max-width:\s*767px\)/);
  assert.match(css, /@media\s*\(max-width:\s*420px\)/);
  assert.match(css, /@media\s*\(min-width:\s*768px\)\s*and\s*\(max-width:\s*1023px\)/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.match(css, /\.venus-shell-drawer/);
  assert.match(css, /\.venus-dashboard-background/);
  assert.match(css, /\[role="dialog"\]:not\(\[aria-label\$="navigation"\]\)/);
});

test("wide sign-up uses the Venus split-screen composition without replacing auth behaviour", () => {
  assert.match(auth, /venus-auth-story/);
  assert.match(auth, /@\/app\/router/);
  assert.match(auth, /@\/lib\/auth/);
});

test("public navigation switches to the full link row only on wide screens", () => {
  assert.match(header, /hidden items-center gap-1 xl:flex/);
  assert.match(header, /aria-controls=\"venus-mobile-nav\"/);
});

test("homepage posters auto-advance every five seconds and respect reduced motion", () => {
  assert.match(hero, /setTimeout\([^\n]+, 5000\)/);
  assert.match(hero, /reducedMotion/);
  assert.doesNotMatch(hero, /venus-poster-controls/);
});

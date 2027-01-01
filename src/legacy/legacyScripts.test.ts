import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { loadLegacyScripts, type LegacyScript } from "./legacyScripts.ts";

const external = (src: string): LegacyScript => ({ src, content: "", attributes: [["src", src]] });

describe("legacy route script loading", () => {
  it("loads page-specific external scripts after another route has loaded", async () => {
    const dom = new JSDOM("<!doctype html><body></body>");
    const registry = new Map<string, Promise<void>>();
    const first = loadLegacyScripts([external("/assets/js/careers.js")], dom.window.document, "https://venuswork.co.ke/careers", registry);
    const firstScript = dom.window.document.querySelector("script[src]");
    assert.ok(firstScript);
    firstScript.dispatchEvent(new dom.window.Event("load"));
    await first;

    const second = loadLegacyScripts([external("/assets/js/movie-shop.js")], dom.window.document, "https://venuswork.co.ke/movie-shop", registry);
    const scripts = dom.window.document.querySelectorAll("script[src]");
    assert.equal(scripts.length, 2);
    const secondScript = scripts[1];
    assert.ok(secondScript);
    secondScript.dispatchEvent(new dom.window.Event("load"));
    await second;
    dom.window.close();
  });

  it("deduplicates a shared external script by resolved URL", async () => {
    const dom = new JSDOM("<!doctype html><body></body>");
    const registry = new Map<string, Promise<void>>();
    const specification = external("../assets/js/shared.js");
    const first = loadLegacyScripts([specification], dom.window.document, "https://venuswork.co.ke/pages/about", registry);
    const second = loadLegacyScripts([specification], dom.window.document, "https://venuswork.co.ke/pages/about", registry);
    assert.equal(dom.window.document.querySelectorAll("script[src]").length, 1);
    dom.window.document.querySelector("script[src]")!.dispatchEvent(new dom.window.Event("load"));
    await Promise.all([first, second]);
    dom.window.close();
  });

  it("runs inline page initializers on each route mount", async () => {
    const dom = new JSDOM("<!doctype html><body></body>", { runScripts: "dangerously" });
    const registry = new Map<string, Promise<void>>();
    const initializer: LegacyScript = {
      src: null,
      content: "window.venusInlineRuns = (window.venusInlineRuns || 0) + 1;",
      attributes: [],
    };
    await loadLegacyScripts([initializer], dom.window.document, "https://venuswork.co.ke/", registry);
    await loadLegacyScripts([initializer], dom.window.document, "https://venuswork.co.ke/", registry);
    assert.equal((dom.window as unknown as { venusInlineRuns: number }).venusInlineRuns, 2);
    dom.window.close();
  });
});

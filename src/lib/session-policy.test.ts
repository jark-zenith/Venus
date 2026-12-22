// Account lock policy in assets/js/supabase-config.js: sessions are kept per
// tab (sessionStorage), old remembered sessions are removed, and a session is
// signed out after 30 minutes without activity.
import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error jsdom ships without type declarations; it is only used by this test.
import { JSDOM } from "jsdom";

const SCRIPT = readFileSync(new URL("../../assets/js/supabase-config.js", import.meta.url), "utf8");
const TOKEN_KEY = "sb-xfaiafiftivdekhuqwnz-auth-token";

interface Fake {
  options: { auth: { storage: Storage } } | null;
  signOuts: unknown[];
  hasSession: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TestWindow = any;

function boot(path: string, setup?: (window: TestWindow) => void) {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: `https://venuswork.co.ke${path}`, runScripts: "outside-only" });
  const window: TestWindow = dom.window;
  open.push(dom);
  const fake: Fake = { options: null, signOuts: [], hasSession: true };
  window.supabase = {
    createClient: (_url: string, _key: string, options: Fake["options"]) => {
      fake.options = options;
      return {
        auth: {
          getSession: async () => ({ data: { session: fake.hasSession ? { user: { id: "u" } } : null } }),
          signOut: async (args: unknown) => {
            fake.signOuts.push(args);
            fake.hasSession = false;
            return { error: null };
          },
        },
      };
    },
  };
  setup?.(window);
  dom.window.eval(SCRIPT);
  return { window, fake, dom };
}

const open: TestWindow[] = [];
afterEach(() => {
  while (open.length) open.pop()?.window.close();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("session lock policy", () => {
  it("keeps sessions in sessionStorage so closing the tab forgets them", () => {
    const { window, fake } = boot("/");
    window.getVenusSupabaseClient();
    assert.equal(fake.options?.auth.storage, window.sessionStorage);
  });

  it("removes sessions remembered in localStorage by older versions", () => {
    const { window } = boot("/", (w) => {
      w.localStorage.setItem(TOKEN_KEY, "{}");
      w.localStorage.setItem(`${TOKEN_KEY}-code-verifier`, "x");
      w.localStorage.setItem("venus_cart", "[]");
    });
    assert.equal(window.localStorage.getItem(TOKEN_KEY), null);
    assert.equal(window.localStorage.getItem(`${TOKEN_KEY}-code-verifier`), null);
    assert.equal(window.localStorage.getItem("venus_cart"), "[]");
  });

  it("signs out this session after 30 idle minutes", async () => {
    const { fake } = boot("/services", (w) => {
      w.sessionStorage.setItem("venus_last_activity", String(Date.now() - 31 * 60 * 1000));
    });
    await settle();
    assert.equal(JSON.stringify(fake.signOuts), JSON.stringify([{ scope: "local" }]));
  });

  it("does not sign out an active session", async () => {
    const { fake } = boot("/services", (w) => {
      w.sessionStorage.setItem("venus_last_activity", String(Date.now() - 5 * 60 * 1000));
    });
    await settle();
    assert.equal(fake.signOuts.length, 0);
  });

  it("does not sign out people sitting in a live meeting", async () => {
    const { fake } = boot("/host-meeting/meeting?code=abc-defg-hjk", (w) => {
      w.sessionStorage.setItem("venus_last_activity", String(Date.now() - 60 * 60 * 1000));
    });
    await settle();
    assert.equal(fake.signOuts.length, 0);
  });
});

// Unit tests for the React route table and the post-login redirect guard.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { appRoutes, matchAppRoute, normalizePath, safeNextPath } from "./routes.ts";

describe("route table", () => {
  it("has unique, clean paths", () => {
    const paths = appRoutes.map((route) => route.path);
    assert.equal(new Set(paths).size, paths.length);
    for (const path of paths) {
      assert.match(path, /^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/);
    }
  });

  it("routes the public root to the new React storefront", () => {
    assert.equal(matchAppRoute("/")?.area, "store");
    assert.equal(matchAppRoute("/")?.path, "/");
    assert.equal(matchAppRoute("/")?.index, true);
  });

  it("keeps private areas out of search indexes", () => {
    for (const route of appRoutes) {
      if (route.area === "workspace" || route.area === "admin" || route.area === "auth") {
        assert.equal(route.index, false, `${route.path} must not be indexed`);
      }
    }
    for (const path of ["/cart", "/checkout", "/checkout/confirmation"]) {
      assert.equal(matchAppRoute(path)?.index, false, `${path} must not be indexed`);
    }
  });

  it("keeps the retired operations-console path outside the React admin routes", () => {
    assert.equal(matchAppRoute("/admin"), undefined);
    assert.equal(matchAppRoute("/admin/"), undefined);
    assert.equal(matchAppRoute("/admin/analytics")?.area, "admin");
  });

  it("leaves remaining public legacy routes to the legacy router", () => {
    for (const path of ["/account", "/movie-shop", "/verify", "/careers", "/pages/about"]) {
      assert.equal(matchAppRoute(path), undefined, `${path} belongs to a legacy page`);
    }
  });

  it("keeps the old Venus City address working", () => {
    assert.equal(matchAppRoute("/venus-city")?.path, "/venus-city");
    assert.equal(matchAppRoute("/venus-city/world/")?.index, false);
  });

  it("normalises trailing slashes", () => {
    assert.equal(normalizePath("/services/"), "/services");
    assert.equal(normalizePath("/"), "/");
    assert.equal(matchAppRoute("/workspace/orders/")?.path, "/workspace/orders");
  });
});

describe("safeNextPath", () => {
  it("accepts same-site app routes and keeps their query", () => {
    assert.equal(safeNextPath("/"), "/");
    assert.equal(safeNextPath("/checkout"), "/checkout");
    assert.equal(safeNextPath("/workspace/receipt?ref=VENUSQ-1"), "/workspace/receipt?ref=VENUSQ-1");
  });

  it("rejects other sites and unknown paths", () => {
    for (const value of [
      "https://evil.example/workspace",
      "//evil.example/workspace",
      "/\\evil.example",
      "javascript:alert(1)",
      "/not-a-route",
      "",
      null,
      undefined,
    ]) {
      assert.equal(safeNextPath(value), "/workspace", `rejected ${String(value)}`);
    }
  });

  it("uses the supplied fallback", () => {
    assert.equal(safeNextPath("https://evil.example", "/services"), "/services");
  });
  it("preserves the legacy account and verification pages as safe destinations", () => {
    assert.equal(safeNextPath("/account?tab=profile"), "/account?tab=profile");
    assert.equal(safeNextPath("/verify?token=example"), "/verify?token=example");
  });

  it("rejects unapproved legacy paths while retaining the same-site boundary", () => {
    assert.equal(safeNextPath("/account/other"), "/workspace");
    assert.equal(safeNextPath("/admin"), "/workspace");
    assert.equal(safeNextPath("https://example.com/account"), "/workspace");
  });

});

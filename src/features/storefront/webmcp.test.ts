import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";

const script = readFileSync(new URL("../../../assets/js/webmcp.js", import.meta.url), "utf8");
function registerVenusTools() {
  const tools = new Map<string, { execute: (input?: Record<string, unknown>) => unknown }>();
  const navigations: string[] = [];
  const catalogue = [
    { service_key: "website", title: "Website design & development", description: "Mobile-friendly websites", category: "Web development", billing_period: "one_time", packages: [{ name: "Core", price_kes: 45000, description: "Landing page" }] },
    { service_key: "security", title: "Cybersecurity", description: "Security reviews and hardening", category: "Security", billing_period: "one_time", packages: [{ name: "Core", price_kes: 60000, description: "Security review" }] },
  ];
  const client = { from(table: string) { assert.equal(table, "service_catalog"); return { select(columns: string) { assert.equal(columns, "service_key,title,description,category,billing_period,packages"); return { eq(column: string, value: unknown) { assert.equal(column, "is_active"); assert.equal(value, true); return { order(columnName: string, options: { ascending: boolean }) { assert.equal(columnName, "sort_order"); assert.equal(options.ascending, true); return Promise.resolve({ data: catalogue, error: null }); } }; } }; } }; } };
  const window = { location: { origin: "https://venuswork.co.ke", assign(url: string) { navigations.push(url); } }, getVenusSupabaseClient: () => client, addEventListener() {} };
  const document = { currentScript: { src: "https://venuswork.co.ke/assets/js/webmcp.js" }, modelContext: { registerTool(tool: { name: string; execute: (input?: Record<string, unknown>) => unknown }) { tools.set(tool.name, tool); return Promise.resolve(); }, waitForToolsUntil() {} } };
  runInNewContext(script, { window, document, URL, Date, Promise, AbortController, console, String, Number, Array, Error });
  return { tools, navigations };
}

test("registers public Venus WebMCP tools and reads the active service catalogue", async () => {
  const { tools } = registerVenusTools();
  assert.deepEqual([...tools.keys()].sort(), ["get_venus_platform_info", "open_venus_quote_form", "open_venus_signup", "search_venus_services"]);
  const info = await tools.get("get_venus_platform_info")!.execute() as { digitalSolutions: { services: Array<{ service_key: string; packages: Array<{ price_kes: number }> }> }; freelancerMarketplace: { status: string } };
  assert.equal(info.digitalSolutions.services.length, 2);
  assert.equal(info.digitalSolutions.services[0].packages[0].price_kes, 45000);
  assert.equal(info.freelancerMarketplace.status, "opening_soon");
  assert.equal(JSON.stringify(info).includes("service_role"), false);
  assert.equal(JSON.stringify(info).includes("customer_email"), false);
  const results = await tools.get("search_venus_services")!.execute({ query: "cybersecurity" }) as { matches: Array<{ service_key: string }> };
  assert.deepEqual(results.matches.map((service) => service.service_key), ["security"]);
  const invalid = await tools.get("search_venus_services")!.execute({ query: "" }) as { isError?: boolean };
  assert.equal(invalid.isError, true);
});

test("public WebMCP actions only navigate to existing Venus forms", () => {
  const { tools, navigations } = registerVenusTools();
  tools.get("open_venus_signup")!.execute();
  tools.get("open_venus_quote_form")!.execute({ service: "website" });
  assert.equal(navigations[0], "https://venuswork.co.ke/signup");
  const quote = new URL(navigations[1]);
  assert.equal(quote.pathname, "/pages/digital-solutions");
  assert.equal(quote.searchParams.get("service"), "website");
  assert.equal(quote.hash, "#quote");
  const invalid = tools.get("open_venus_quote_form")!.execute({ service: "unknown" }) as { isError?: boolean };
  assert.equal(invalid.isError, true);
});

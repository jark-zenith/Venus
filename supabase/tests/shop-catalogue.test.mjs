// Access-control and pricing tests for the public Venus Shop catalogue.
// These run against the in-memory PGlite database built from every repository migration.

import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDatabase, createUser, rpc, rejects } from "./helpers.mjs";

describe("Venus Shop catalogue and manual enquiries", () => {
  let db;
  let owner;
  let customer;

  before(async () => {
    db = await createDatabase();
    owner = await createUser(db, { email: "shop-owner@example.com", first: "Shop", last: "Owner" });
    await db.query("insert into public.admin_users (user_id) values ($1)", [owner]);
    customer = await createUser(db, { email: "shop-customer@example.com", first: "Shop", last: "Customer" });
  });

  it("seeds 45 published electronics listings and provisional prices for the 38 with a market source", async () => {
    const rows = await rpc(db, null,
      "select count(*)::int as total, count(*) filter (where is_published)::int as published, count(*) filter (where venus_price_kes is not null)::int as priced, count(*) filter (where venus_price_kes is null)::int as quote_only from public.shop_products");
    assert.equal(rows[0].total, 45);
    assert.equal(rows[0].published, 45);
    assert.equal(rows[0].priced, 38);
    assert.equal(rows[0].quote_only, 7);
  });

  it("shows only published products to customers while admins can manage hidden entries", async () => {
    const hiddenProduct = {
      slug: "admin-only-test-product",
      title: "Admin Only Test Product",
      category: "Test Devices",
      description: "Temporary unpublished catalogue test.",
      specifications: [],
      condition: "confirm",
      is_published: false,
      sort_order: 9998,
    };
    await rpc(db, owner,
      "select public.admin_save_shop_product($1::jsonb,$2::jsonb)",
      [JSON.stringify(hiddenProduct), JSON.stringify([])],
    );
    const publicRows = await rpc(db, null,
      "select count(*)::int as total from public.shop_products where slug = 'admin-only-test-product'");
    const customerRows = await rpc(db, customer,
      "select count(*)::int as total from public.shop_products where slug = 'admin-only-test-product'");
    const adminRows = await rpc(db, owner,
      "select count(*)::int as total from public.shop_products where slug = 'admin-only-test-product'");
    assert.equal(publicRows[0].total, 0);
    assert.equal(customerRows[0].total, 0);
    assert.equal(adminRows[0].total, 1);
  });

  it("defines public read and enquiry-insert policies while protecting price sources and enquiry queues", async () => {
    const { rows } = await db.query(
      `select tablename,cmd,roles,qual,with_check
       from pg_policies
       where schemaname = 'public'
         and tablename in ('shop_products','shop_product_price_sources','shop_product_enquiries','movie_shop_enquiries')`,
    );
    const findPolicy = (table, command) => rows.find((policy) => policy.tablename === table && policy.cmd === command);
    const productAnonRead = rows.filter((policy) => policy.tablename === "shop_products" && policy.cmd === "SELECT" && policy.roles.includes("anon"));
    const productAuthRead = rows.filter((policy) => policy.tablename === "shop_products" && policy.cmd === "SELECT" && policy.roles.includes("authenticated"));
    assert.equal(productAnonRead.length, 1);
    assert.equal(productAuthRead.length, 1);
    assert.ok(findPolicy("shop_product_price_sources", "ALL")?.roles.includes("authenticated"));
    assert.ok(findPolicy("shop_product_enquiries", "INSERT")?.roles.includes("anon"));
    assert.ok(findPolicy("shop_product_enquiries", "INSERT")?.roles.includes("authenticated"));
    assert.ok(findPolicy("shop_product_enquiries", "SELECT")?.roles.includes("authenticated"));
    assert.ok(findPolicy("shop_product_enquiries", "UPDATE")?.roles.includes("authenticated"));
    assert.equal(findPolicy("movie_shop_enquiries", "INSERT")?.roles.includes("anon"), false);
    assert.ok(findPolicy("movie_shop_enquiries", "INSERT")?.roles.includes("authenticated"));
    assert.ok(findPolicy("movie_shop_enquiries", "SELECT")?.roles.includes("authenticated"));
    assert.ok(findPolicy("movie_shop_enquiries", "UPDATE")?.roles.includes("authenticated"));
    assert.equal(findPolicy("shop_product_enquiries", "DELETE"), undefined);
    assert.equal(findPolicy("movie_shop_enquiries", "DELETE"), undefined);
  });

  it("calculates a provisional 5% markup from one or more distinct retailer prices", async () => {
    const product = {
      slug: "pricing-rule-test-device",
      title: "Pricing Rule Test Device",
      category: "Test Devices",
      brand: "Test",
      model: "TR-01",
      description: "Temporary database test product.",
      specifications: ["Test specification"],
      condition: "new",
      availability_note: "Test only",
      is_published: true,
      sort_order: 9999,
    };
    const twoSources = [
      { retailer_name: "Retailer One", price_kes: 1000, source_url: "https://retailer-one.example/product" },
      { retailer_name: "Retailer Two", price_kes: 1050, source_url: "https://retailer-two.example/product" },
    ];
    const provisional = await rpc(db, owner,
      "select public.admin_save_shop_product($1::jsonb,$2::jsonb) as result",
      [JSON.stringify(product), JSON.stringify(twoSources)],
    );
    assert.equal(provisional[0].result.source_count, 2);
    assert.equal(Number(provisional[0].result.market_average_kes), 1025);
    assert.equal(provisional[0].result.venus_price_kes, 1077);

    const threeSources = [...twoSources, {
      retailer_name: "Retailer Three", price_kes: 1100, source_url: "https://retailer-three.example/product",
    }];
    const priced = await rpc(db, owner,
      "select public.admin_save_shop_product($1::jsonb,$2::jsonb) as result",
      [JSON.stringify(product), JSON.stringify(threeSources)],
    );
    assert.equal(priced[0].result.source_count, 3);
    assert.equal(Number(priced[0].result.market_average_kes), 1050);
    assert.equal(priced[0].result.venus_price_kes, 1103);
    const stored = await rpc(db, null,
      "select venus_price_kes from public.shop_products where slug = 'pricing-rule-test-device'");
    assert.equal(stored[0].venus_price_kes, 1103);
  });

  it("blocks non-admin product writes and unauthenticated price-save RPC calls", async () => {
    const product = {
      slug: "unauthorized-test-device", title: "Unauthorized Test Device", category: "Test Devices",
      description: "Should not be saved.", specifications: [], condition: "confirm",
      is_published: true, sort_order: 10000,
    };
    await rejects(rpc(db, customer,
      "select public.admin_save_shop_product($1::jsonb,$2::jsonb)",
      [JSON.stringify(product), JSON.stringify([])],
    ), /Administrator access is required/);
    await rejects(rpc(db, null,
      "select public.admin_save_shop_product($1::jsonb,$2::jsonb)",
      [JSON.stringify(product), JSON.stringify([])],
    ), /permission denied/);
  });
});

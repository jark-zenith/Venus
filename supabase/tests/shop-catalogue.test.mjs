// Access-control and pricing tests for the public Venus Shop catalogue.
// These run against the in-memory PGlite database built from every repository migration.

import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDatabase, createUser, rpc, rejects } from "./helpers.mjs";

describe("Venus Shop catalogue and manual enquiries", () => {
  let db;
  let owner;
  let customer;
  let movieProductId;
  let productEnquiryId;
  let movieEnquiryId;

  before(async () => {
    db = await createDatabase();
    owner = await createUser(db, { email: "shop-owner@example.com", first: "Shop", last: "Owner" });
    await db.query("insert into public.admin_users (user_id) values ($1)", [owner]);
    customer = await createUser(db, { email: "shop-customer@example.com", first: "Shop", last: "Customer" });
    movieProductId = (await db.query(
      `insert into public.movie_shop_products (slug,title,product_type,price_kes,is_published,rights_confirmed,is_test_only)
       values ('manual-enquiry-title','Manual Enquiry Title','movie',500,true,true,false) returning id`,
    )).rows[0].id;
  });

  it("seeds 45 published electronics listings without an unverified public price", async () => {
    const rows = await rpc(db, null,
      "select count(*)::int as total, count(*) filter (where is_published)::int as published, count(*) filter (where venus_price_kes is not null)::int as priced from public.shop_products");
    assert.equal(rows[0].total, 45);
    assert.equal(rows[0].published, 45);
    assert.equal(rows[0].priced, 0);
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

  it("allows public catalogue reads but keeps comparison prices admin-only", async () => {
    const visible = await rpc(db, null, "select count(*)::int as total from public.shop_products where is_published = true");
    assert.equal(visible[0].total, 45);
    await rejects(rpc(db, null, "select * from public.shop_product_price_sources"), /permission denied/);
    await rejects(rpc(db, customer, "select * from public.shop_product_price_sources"), /permission denied/);
    const adminSources = await rpc(db, owner, "select count(*)::int as total from public.shop_product_price_sources");
    assert.ok(adminSources[0].total >= 30);
  });

  it("accepts anonymous product enquiries but does not expose enquiry rows publicly", async () => {
    const product = (await rpc(db, null, "select id,title from public.shop_products where is_published = true order by sort_order limit 1"))[0];
    const inserted = await rpc(db, null,
      `insert into public.shop_product_enquiries
       (product_id,product_title,customer_name,customer_email,customer_phone,status)
       values ($1,$2,'Amina Otieno','amina@example.com','+254712345678','new') returning id`,
      [product.id, product.title],
    );
    productEnquiryId = inserted[0].id;
    assert.ok(productEnquiryId);
    await rejects(rpc(db, null, "select * from public.shop_product_enquiries"), /permission denied/);
    await rejects(rpc(db, customer, "select * from public.shop_product_enquiries"), /permission denied/);
  });

  it("allows only administrators to read and update product enquiries", async () => {
    const customerUpdate = await rpc(db, customer,
      "update public.shop_product_enquiries set status = 'contacted' where id = $1 returning id",
      [productEnquiryId],
    );
    assert.equal(customerUpdate.length, 0);
    const adminRows = await rpc(db, owner,
      "select customer_email,status from public.shop_product_enquiries where id = $1",
      [productEnquiryId],
    );
    assert.equal(adminRows[0].customer_email, "amina@example.com");
    const updated = await rpc(db, owner,
      "update public.shop_product_enquiries set status = 'contacted' where id = $1 returning id",
      [productEnquiryId],
    );
    assert.equal(updated.length, 1);
  });

  it("accepts Movie Shop enquiries without sign-in or payment and keeps them admin-only", async () => {
    const inserted = await rpc(db, null,
      `insert into public.movie_shop_enquiries
       (product_id,product_title,product_type,customer_name,customer_email,customer_phone,status)
       values ($1,'Manual Enquiry Title','movie','Brian Kamau','brian@example.com','+254700000000','new') returning id`,
      [movieProductId],
    );
    movieEnquiryId = inserted[0].id;
    assert.ok(movieEnquiryId);
    await rejects(rpc(db, null, "select * from public.movie_shop_enquiries"), /permission denied/);
    const adminRows = await rpc(db, owner,
      "select customer_email,status from public.movie_shop_enquiries where id = $1",
      [movieEnquiryId],
    );
    assert.equal(adminRows[0].customer_email, "brian@example.com");
  });

  it("calculates the 5% markup only after three distinct retailer prices", async () => {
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
    const unpriced = await rpc(db, owner,
      "select public.admin_save_shop_product($1::jsonb,$2::jsonb) as result",
      [JSON.stringify(product), JSON.stringify(twoSources)],
    );
    assert.equal(unpriced[0].result.source_count, 2);
    assert.equal(unpriced[0].result.venus_price_kes, null);

    const threeSources = [...twoSources, {
      retailer_name: "Retailer Three", price_kes: 1100, source_url: "https://retailer-three.example/product",
    }];
    const priced = await rpc(db, owner,
      "select public.admin_save_shop_product($1::jsonb,$2::jsonb) as result",
      [JSON.stringify(product), JSON.stringify(threeSources)],
    );
    assert.equal(priced[0].result.source_count, 3);
    assert.equal(Number(priced[0].result.market_average_kes), 1050);
    assert.equal(priced[0].result.venus_price_kes, 1100);
    const stored = await rpc(db, null,
      "select venus_price_kes from public.shop_products where slug = 'pricing-rule-test-device'");
    assert.equal(stored[0].venus_price_kes, 1100);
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

import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDatabase, createUser, rpc } from "./helpers.mjs";

describe("Venus Shop provisional pricing", () => {
  let db;
  let owner;

  before(async () => {
    db = await createDatabase();
    owner = await createUser(db, { email: "shop-owner@example.com", first: "Shop", last: "Owner" });
    await db.query("insert into public.admin_users (user_id) values ($1)", [owner]);
  });

  it("publishes a provisional price from one market source plus at least 5%", async () => {
    const product = {
      slug: "pricing-one-source-test",
      title: "Pricing One Source Test",
      category: "Accessories",
      condition: "new",
      is_published: true,
    };
    const sources = [{
      retailer_name: "Test Kenyan Retailer",
      price_kes: 1299,
      source_url: "https://retailer.example.ke/product",
    }];

    const result = (await rpc(
      db,
      owner,
      "select public.admin_save_shop_product($1::jsonb, $2::jsonb) as result",
      [JSON.stringify(product), JSON.stringify(sources)],
    ))[0].result;

    assert.equal(result.source_count, 1);
    assert.equal(result.venus_price_kes, 1364);
    assert.equal(result.markup_percent, 5);

    const saved = (await db.query(
      "select venus_price_kes, condition from public.shop_products where id = $1",
      [result.product_id],
    )).rows[0];
    assert.equal(saved.venus_price_kes, 1364);
    assert.equal(saved.condition, "new");
  });

  it("leaves products without a market source unpriced and quote-only", async () => {
    const product = {
      slug: "pricing-no-source-test",
      title: "Pricing No Source Test",
      category: "Accessories",
      condition: "confirm",
      is_published: true,
    };

    const result = (await rpc(
      db,
      owner,
      "select public.admin_save_shop_product($1::jsonb, '[]'::jsonb) as result",
      [JSON.stringify(product)],
    ))[0].result;

    assert.equal(result.source_count, 0);
    assert.equal(result.venus_price_kes, null);
    const saved = (await db.query(
      "select venus_price_kes from public.shop_products where id = $1",
      [result.product_id],
    )).rows[0];
    assert.equal(saved.venus_price_kes, null);
  });
});

// Public Movie Shop visibility and enquiry-abuse regression tests.
import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDatabase, createUser, rpc } from "./helpers.mjs";

describe("public Movie Shop access and enquiry limits", () => {
  let db;
  let testOnlyProductId;
  let hiddenTestOnlyProductId;
  let publicMovieId;
  let shopProduct;
  let customerId;

  before(async () => {
    db = await createDatabase();
    customerId = await createUser(db, { email: "movie-customer@example.com", first: "Movie", last: "Customer" });
    testOnlyProductId = (await db.query(
      "insert into public.movie_shop_products (slug, title, price_kes, rights_confirmed, is_test_only, is_published) values ('security-test-only', 'Security Test Only', 300, true, true, true) returning id",
    )).rows[0].id;
    hiddenTestOnlyProductId = (await db.query(
      "insert into public.movie_shop_products (slug, title, price_kes, rights_confirmed, is_test_only, is_published) values ('security-hidden-test-only', 'Security Hidden Test Only', 300, false, true, true) returning id",
    )).rows[0].id;
    publicMovieId = (await db.query(
      "insert into public.movie_shop_products (slug, title, price_kes, rights_confirmed, is_test_only, is_published) values ('security-public-movie', 'Security Public Movie', 300, true, false, true) returning id",
    )).rows[0].id;
    shopProduct = (await db.query("select id, title from public.shop_products where is_published = true limit 1")).rows[0];
  });

  it("exposes published rights-confirmed non-test movies and hides test-only listings", async () => {
    const visible = await rpc(db, null, "select id from public.movie_shop_products where is_published = true");
    assert.ok(visible.some((row) => row.id === publicMovieId));
    assert.ok(visible.every((row) => row.id !== testOnlyProductId));
    assert.ok(visible.every((row) => row.id !== hiddenTestOnlyProductId));
  });

  it("blocks anonymous enquiries for test-only movie listings", async () => {
    await assert.rejects(
      rpc(db, null,
        "insert into public.movie_shop_enquiries (product_id, product_title, product_type, customer_name, customer_email, customer_phone, message) values ($1, 'Test Only', 'movie', 'Security Test', 'movie-hidden@example.test', '+254700000001', 'Must be blocked')",
        [testOnlyProductId],
      ),
      /row-level security|permission denied/i,
    );
  });

  it("allows a public enquiry for a published non-test movie listing", async () => {
    await rpc(db, customerId,
      "insert into public.movie_shop_enquiries (product_id, product_title, product_type, user_id, customer_name, customer_email, customer_phone, message) values ($1, 'Security Public Movie', 'movie', $2, 'Security Test', 'movie-public@example.test', '+254700000002', 'Customer enquiry')",
      [publicMovieId, customerId],
    );
  });

  it("rate-limits repeated product enquiries by email", async () => {
    const insert = "insert into public.shop_product_enquiries (product_id, product_title, customer_name, customer_email, customer_phone, message) values ($1, $2, 'Security Test', 'shop-rate@example.test', '+254700000003', 'Rate limit test')";
    for (let i = 0; i < 3; i++) await rpc(db, null, insert, [shopProduct.id, shopProduct.title]);
    await assert.rejects(
      rpc(db, null, insert, [shopProduct.id, shopProduct.title]),
      /Too many product enquiries/i,
    );
  });

  it("rate-limits repeated movie enquiries by email", async () => {
    const insert = "insert into public.movie_shop_enquiries (product_id, product_title, product_type, user_id, customer_name, customer_email, customer_phone, message) values ($1, 'Security Public Movie', 'movie', $2, 'Security Test', 'movie-rate@example.test', '+254700000004', 'Rate limit test')";
    for (let i = 0; i < 3; i++) await rpc(db, customerId, insert, [publicMovieId, customerId]);
    await assert.rejects(
      rpc(db, customerId, insert, [publicMovieId, customerId]),
      /Too many movie enquiries/i,
    );
  });
});

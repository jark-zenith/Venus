import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createDatabase, createUser, rejects, rpc } from "./helpers.mjs";

const callback = readFileSync(new URL("../functions/mpesa-callback/index.ts", import.meta.url), "utf8");
const apply = readFileSync(new URL("../functions/_shared/mpesa-apply.ts", import.meta.url), "utf8");
const query = readFileSync(new URL("../functions/mpesa-query/index.ts", import.meta.url), "utf8");
const reconcile = readFileSync(new URL("../functions/mpesa-reconcile/index.ts", import.meta.url), "utf8");
const hostMeeting = readFileSync(new URL("../functions/host-meeting/index.ts", import.meta.url), "utf8");
const gemmaPage = readFileSync(new URL("../../src/features/admin/GemmaPage.tsx", import.meta.url), "utf8");
const paystack = readFileSync(new URL("../functions/_shared/quote-payments.ts", import.meta.url), "utf8");
const webhook = readFileSync(new URL("../functions/paystack-webhook/index.ts", import.meta.url), "utf8");
const headers = readFileSync(new URL("../../_headers", import.meta.url), "utf8");
const renderConfig = readFileSync(new URL("../../render.yaml", import.meta.url), "utf8");
const vercelConfig = readFileSync(new URL("../../vercel.json", import.meta.url), "utf8");
const prerender = readFileSync(new URL("../../scripts/prerender.mjs", import.meta.url), "utf8");

describe("security hardening migration", () => {
  let db;
  let owner;

  before(async () => {
    db = await createDatabase();
    owner = await createUser(db, { email: "owner-security@example.com" });
    await db.query("insert into public.admin_users (user_id) values ($1)", [owner]);
  });

  it("keeps the M-Pesa confirmation queue closed to clients", async () => {
    const grants = await db.query(`
      select
        has_table_privilege('anon', 'public.mpesa_confirmation_queue', 'select') as anon_select,
        has_table_privilege('authenticated', 'public.mpesa_confirmation_queue', 'select') as auth_select
    `);
    assert.deepEqual(grants.rows[0], { anon_select: false, auth_select: false });
  });

  it("requires owner AAL2 for is_admin and has_permission", async () => {
    assert.equal((await rpc(db, owner, "select private.is_admin() as allowed", [], "aal1"))[0].allowed, false);
    assert.equal((await rpc(db, owner, "select private.has_permission('analytics.view') as allowed", [], "aal1"))[0].allowed, false);
    assert.equal((await rpc(db, owner, "select private.is_admin() as allowed", [], "aal2"))[0].allowed, true);
    assert.equal((await rpc(db, owner, "select private.has_permission('analytics.view') as allowed", [], "aal2"))[0].allowed, true);
  });

  it("shares Ivy public rate-limit counters in Postgres", async () => {
    const allowed = await rpc(
      db,
      null,
      "select public.consume_edge_rate_limit('ivy-public-assistant', '203.0.113.10', 2, 600) as allowed",
    );
    assert.equal(allowed[0].allowed, true);
    assert.equal((await rpc(db, null, "select public.consume_edge_rate_limit('ivy-public-assistant', '203.0.113.10', 2, 600) as allowed"))[0].allowed, true);
    assert.equal((await rpc(db, null, "select public.consume_edge_rate_limit('ivy-public-assistant', '203.0.113.10', 2, 600) as allowed"))[0].allowed, false);
    assert.equal((await rpc(db, null, "select public.consume_edge_rate_limit('other-bucket', '203.0.113.10', 2, 600) as allowed"))[0].allowed, false);
  });

  it("keeps public form inserts on customer columns and overwrites client timestamps", async () => {
    const quoteGrant = await db.query(`
      select
        has_column_privilege('anon', 'public.quote_requests', 'email', 'insert') as email_insert,
        has_column_privilege('anon', 'public.quote_requests', 'created_at', 'insert') as created_insert,
        has_table_privilege('anon', 'public.quote_requests', 'insert') as table_insert
    `);
    assert.equal(quoteGrant.rows[0].email_insert, true);
    assert.equal(quoteGrant.rows[0].created_insert, false);

    await rpc(
      db,
      null,
      `insert into public.quote_requests (name, email, service, details)
       values ('Amina Otieno', 'amina-limit@example.com', 'website', 'A five page company website with a contact form.')`,
    );
    await rejects(
      rpc(
        db,
        null,
        `insert into public.quote_requests (name, email, service, details, created_at)
         values ('Amina Otieno', 'amina-limit@example.com', 'website', 'A five page company website with a contact form.', now() - interval '2 days')`,
      ),
      /permission denied|Too many requests/i,
    );

    const visitorGrant = await db.query(`
      select has_column_privilege('anon', 'public.visitor_messages', 'created_at', 'insert') as created_insert
    `);
    assert.equal(visitorGrant.rows[0].created_insert, false);

    const enquiryGrant = await db.query(`
      select has_column_privilege('anon', 'public.shop_product_enquiries', 'created_at', 'insert') as created_insert
    `);
    assert.equal(enquiryGrant.rows[0].created_insert, false);
  });
});

describe("payment verification and CSP", () => {
  it("confirms M-Pesa callbacks with Daraja STK Query and a saved CheckoutRequestID", () => {
    assert.match(callback, /queryStkPush/);
    assert.match(callback, /matchedPayment/);
    assert.match(callback, /mpesa_confirmation_queue/);
    assert.match(callback, /markMpesaAwaitingConfirmation/);
    assert.match(apply, /awaiting_confirmation/);
    assert.match(query, /applyMpesaCallback/);
    assert.match(reconcile, /queryStkPush/);
    assert.match(reconcile, /MPESA_CONFIRMATION_MAX_AGE_MS/);
    assert.match(hostMeeting, /queryStkPush/);
  });

  it("verifies Paystack webhooks with HMAC SHA512 and re-checks the transaction API", () => {
    assert.match(paystack, /HMAC/);
    assert.match(paystack, /SHA-512/);
    assert.match(paystack, /x-paystack-signature/);
    assert.match(paystack, /PAYSTACK_SECRET_KEY/);
    assert.match(webhook, /validPaystackWebhook/);
    assert.match(webhook, /verifyPaystack/);
    assert.match(webhook, /transaction\/verify/);
  });

  it("self-hosts the pinned Supabase browser SDK and drops the broad jsDelivr script source", () => {
    for (const source of [headers, renderConfig, vercelConfig, prerender]) {
      assert.match(source, /script-src 'self'/);
      assert.doesNotMatch(source, /script-src 'self' https:\/\/cdn\.jsdelivr\.net/);
    }
    assert.match(prerender, /\/assets\/js\/vendor\/supabase-js-2\.120\.0\.js/);
    assert.match(prerender, /sha384-WNkkpSDVun\+\+lc5olg6hk3UJoG6WIndnfdfLtjOTYBJYWqroRMUETn46wGgXAmM5/);
    assert.match(renderConfig, /npm ci && npm run build/);
    assert.match(vercelConfig, /"installCommand": "npm ci"/);
    assert.match(gemmaPage, /libsampleratePath: "\/assets\/js\/vendor\/libsamplerate-2\.1\.2\.worklet\.js"/);
    for (const source of [headers, renderConfig, vercelConfig, prerender]) {
      assert.match(source, /worker-src 'self'/);
    }
  });
});

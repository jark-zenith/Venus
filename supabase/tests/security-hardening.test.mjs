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
const vaultMigration = readFileSync(new URL("../migrations/20270101170000_mpesa_atomic_apply_vault_cron_and_inflight.sql", import.meta.url), "utf8");
const quoteVerify = readFileSync(new URL("../functions/service-quote-verify/index.ts", import.meta.url), "utf8");
const quoteCheckout = readFileSync(new URL("../functions/service-quote-checkout/index.ts", import.meta.url), "utf8");
const shopCheckout = readFileSync(new URL("../functions/shop-product-checkout/index.ts", import.meta.url), "utf8");
const shopVerify = readFileSync(new URL("../functions/shop-product-verify/index.ts", import.meta.url), "utf8");
const movieCheckout = readFileSync(new URL("../functions/movie-shop-checkout/index.ts", import.meta.url), "utf8");
const movieVerify = readFileSync(new URL("../functions/movie-shop-verify/index.ts", import.meta.url), "utf8");
const stkPush = readFileSync(new URL("../functions/mpesa-stk-push/index.ts", import.meta.url), "utf8");
const paymentsPage = readFileSync(new URL("../../src/features/workspace/PaymentsPage.tsx", import.meta.url), "utf8");
const AWAITING_MESSAGE = "We've received your M-Pesa payment and are confirming it. No need to pay again.";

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
    assert.match(apply, /apply_mpesa_stk_callback/);
    assert.match(reconcile, /expireMpesaConfirmation/);
    assert.match(callback, /apply_failed|Could not apply M-Pesa callback/);
  });

  it("treats awaiting_confirmation as in flight and shows the customer confirmation message", () => {
    for (const source of [quoteVerify, quoteCheckout, shopCheckout, shopVerify, movieCheckout, movieVerify, hostMeeting, stkPush, paymentsPage]) {
      assert.match(source, /awaiting_confirmation/);
    }
    for (const source of [quoteVerify, quoteCheckout, shopCheckout, shopVerify, movieCheckout, movieVerify, hostMeeting, stkPush, paymentsPage]) {
      assert.match(source, new RegExp(AWAITING_MESSAGE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    }
    assert.match(stkPush, /awaiting_confirmation/);
    assert.match(stkPush, /\.eq\("status", "awaiting_confirmation"\)/);
    assert.doesNotMatch(stkPush, /in\("status", \["initiated", "pending", "awaiting_confirmation"\]\)\.gte\("created_at"/);
    assert.match(hostMeeting, /"pending", "awaiting_confirmation"/);
    assert.match(hostMeeting, /intent\.status === "awaiting_confirmation"/);
    assert.match(shopCheckout, /full 24-hour reconcile window/);
    assert.match(movieCheckout, /full 24-hour reconcile window/);
    assert.match(quoteCheckout, /awaitingAttempt\?\.status === "awaiting_confirmation"/);
  });

  it("reads the reconcile token from Vault and keeps the old settings fallback out of SQL", () => {
    assert.match(vaultMigration, /vault\.decrypted_secrets/);
    assert.match(vaultMigration, /mpesa_reconcile_token/);
    assert.match(vaultMigration, /mpesa_reconcile_token is missing from Supabase Vault/);
    assert.doesNotMatch(vaultMigration, /app\.settings\.mpesa_reconcile_token/);
    assert.match(vaultMigration, /awaiting_confirmation/);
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

describe("atomic M-Pesa apply and expiry", () => {
  let db;
  let host;

  before(async () => {
    db = await createDatabase();
    host = await createUser(db, { email: "mpesa-apply@example.com" });
  });

  it("applies a confirmed Host Meeting callback once and expires a stale confirmation into review", async () => {
    await db.query(
      `insert into public.host_meeting_payment_intents
        (user_id, customer_email, plan, hours, amount_minor, currency, provider, reference, return_url, status, amount_kes, checkout_request_id)
       values ($1, 'mpesa-apply@example.com', 'prepaid', 1, 500, 'USD', 'mpesa', 'VENUSHM-atomic-apply-intent-0001',
        'https://venuswork.co.ke/host-meeting/new', 'awaiting_confirmation', 650, 'ws_CO_ATOMICAPPLY')`,
      [host],
    );
    const applied = await db.query(
      `select public.apply_mpesa_stk_callback('ws_CO_ATOMICAPPLY', 0, 650, 'QKTESTRECEIPT', 'ok') as result`,
    );
    assert.equal(applied.rows[0].result.ok, true);
    const paid = await db.query(`select status, mpesa_receipt from public.host_meeting_payment_intents where checkout_request_id = 'ws_CO_ATOMICAPPLY'`);
    assert.equal(paid.rows[0].status, "paid");
    assert.equal(paid.rows[0].mpesa_receipt, "QKTESTRECEIPT");
    const again = await db.query(
      `select public.apply_mpesa_stk_callback('ws_CO_ATOMICAPPLY', 0, 650, 'QKTESTRECEIPT', 'ok') as result`,
    );
    assert.equal(again.rows[0].result.ok, true);

    await db.query(
      `insert into public.host_meeting_payment_intents
        (user_id, customer_email, plan, hours, amount_minor, currency, provider, reference, return_url, status, amount_kes, checkout_request_id)
       values ($1, 'mpesa-apply@example.com', 'prepaid', 1, 500, 'USD', 'mpesa', 'VENUSHM-expire-intent-0000001',
        'https://venuswork.co.ke/host-meeting/new', 'awaiting_confirmation', 650, 'ws_CO_EXPIREAPPLY')`,
      [host],
    );
    await db.query(
      `insert into public.mpesa_confirmation_queue (checkout_request_id, result_code, amount_kes, receipt, payload, status)
       values ('ws_CO_EXPIREAPPLY', 0, 650, 'QKEXPIRE', '{"Body":{"stkCallback":{"CheckoutRequestID":"ws_CO_EXPIREAPPLY","ResultCode":0}}}'::jsonb, 'awaiting_confirmation')`,
    );
    const expired = await db.query(`select public.expire_mpesa_confirmation('ws_CO_EXPIREAPPLY') as result`);
    assert.equal(expired.rows[0].result.status, "expired");
    const reviewed = await db.query(`select status from public.host_meeting_payment_intents where checkout_request_id = 'ws_CO_EXPIREAPPLY'`);
    assert.equal(reviewed.rows[0].status, "review_required");
    const queue = await db.query(`select status from public.mpesa_confirmation_queue where checkout_request_id = 'ws_CO_EXPIREAPPLY'`);
    assert.equal(queue.rows[0].status, "expired");
    const audit = await db.query(`select action from public.audit_log where action = 'MPESA_CONFIRMATION_EXPIRED' and entity_id = 'ws_CO_EXPIREAPPLY'`);
    assert.equal(audit.rows.length, 1);
  });

  it("keeps apply and expire functions closed to client roles", async () => {
    const grants = await db.query(`
      select
        has_function_privilege('anon', 'public.apply_mpesa_stk_callback(text, integer, numeric, text, text)', 'execute') as anon_apply,
        has_function_privilege('authenticated', 'public.expire_mpesa_confirmation(text)', 'execute') as auth_expire,
        has_function_privilege('service_role', 'public.apply_mpesa_stk_callback(text, integer, numeric, text, text)', 'execute') as service_apply
    `);
    assert.deepEqual(grants.rows[0], { anon_apply: false, auth_expire: false, service_apply: true });
  });
});

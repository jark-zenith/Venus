// Behavioural tests for the Venus database: applies the Supabase stand-ins and
// every repository migration, in order, to an in-memory PGlite (WASM Postgres)
// database, then exercises RLS policies and RPCs as anon / authenticated users.
// 
// Run with: npm test   (no network, no Supabase project, no production access)

import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  createDatabase,
  createUser,
  migrationsDir,
  rejects,
  rpc,
  sampleContact,
  sampleItems,
} from "./helpers.mjs";

describe("Venus database migrations and access rules", () => {
  let db;
  let owner;
  let client;
  let otherClient;
  let staff;
  let freelancer;
  let googleUser;

  before(async () => {
    db = await createDatabase();
    owner = await createUser(db, { email: "owner@example.com", first: "Venus", last: "Owner" });
    await db.query("insert into public.admin_users (user_id) values ($1)", [owner]);
    client = await createUser(db, { email: "amina@example.com", first: "Amina", last: "Otieno" });
    otherClient = await createUser(db, { email: "brian@example.com", first: "Brian", last: "Kamau" });
    staff = await createUser(db, { email: "staff@example.com", first: "Staff", last: "Member" });
    freelancer = await createUser(db, { email: "dev@example.com", first: "Dev", last: "Person", type: "freelancer" });
    googleUser = await createUser(db, { email: "google@example.com", type: null, provider: "google" });
  });

  describe("A. audit trigger identity lookup", () => {
    it("audits account_status updates (keyed by user_id) without failing", async () => {
      await rpc(db, owner, "update public.account_status set verification_status = 'verified' where user_id = $1", [freelancer]);
      const rows = (await db.query(
        "select entity_id from public.audit_log where entity = 'account_status' and entity_id = $1",
        [freelancer],
      )).rows;
      assert.equal(rows.length, 1);
    });

    it("leaves an already repaired log_change() untouched when re-run", async () => {
      const before = (await db.query("select pg_get_functiondef('private.log_change'::regproc) as d")).rows[0].d;
      await db.exec(readFileSync(path.join(migrationsDir, "20261222134835_repo_consistency_and_admin_access.sql"), "utf8"));
      const after = (await db.query("select pg_get_functiondef('private.log_change'::regproc) as d")).rows[0].d;
      assert.equal(after, before);
      assert.doesNotMatch(after, /new\.id::text/);
    });
  });

  describe("B. Movie Shop fulfilment RPC", () => {
    let liveProduct;
    let paidOrder;
    let testOrder;

    before(async () => {
      liveProduct = (await db.query(
        `insert into public.movie_shop_products (slug, title, price_kes, rights_confirmed, is_test_only)
         values ('licensed-title', 'Licensed Title', 300, true, false) returning id`,
      )).rows[0].id;
      const seeded = (await db.query(
        `insert into public.movie_shop_products (slug, title, price_kes, rights_confirmed, is_test_only)
         values ('test-only-title', 'Test-only Title', 50, true, true) returning id`,
      )).rows[0].id;
      paidOrder = (await db.query(
        `insert into public.movie_shop_orders (product_id, user_id, customer_email, product_title, product_type, amount_kes, status, test_mode, payment_reference, paid_at)
         values ($1, $2, 'amina@example.com', 'Licensed Title', 'movie', 300, 'paid', false, 'VENUSM-live-0000000000000000000001', now()) returning id`,
        [liveProduct, client],
      )).rows[0].id;
      testOrder = (await db.query(
        `insert into public.movie_shop_orders (product_id, user_id, customer_email, product_title, product_type, amount_kes, status, test_mode, payment_reference, paid_at)
         values ($1, $2, 'amina@example.com', 'Seeded', 'movie', 50, 'paid', true, 'VENUSM-test-0000000000000000000001', now()) returning id`,
        [seeded, client],
      )).rows[0].id;
    });

    it("keeps direct table updates blocked for signed-in users", async () => {
      await rejects(
        rpc(db, owner, "update public.movie_shop_orders set fulfillment_status = 'sent', delivered_at = now() where id = $1", [paidOrder]),
        /permission denied/,
      );
    });

    it("rejects non-administrators", async () => {
      await rejects(
        rpc(db, client, "select public.admin_set_movie_order_fulfilment($1, 'awaiting_delivery')", [paidOrder]),
        /Only Venus administrators/,
      );
    });

    it("never fulfils test-mode orders", async () => {
      await rejects(
        rpc(db, owner, "select public.admin_set_movie_order_fulfilment($1, 'awaiting_delivery')", [testOrder]),
        /Test-mode orders can never be fulfilled/,
      );
    });

    it("requires queueing before recording delivery, then audits both steps", async () => {
      await rejects(
        rpc(db, owner, "select public.admin_set_movie_order_fulfilment($1, 'sent')", [paidOrder]),
        /Queue the order/,
      );
      await rpc(db, owner, "select public.admin_set_movie_order_fulfilment($1, 'awaiting_delivery')", [paidOrder]);
      await rejects(
        rpc(db, owner, "select public.admin_set_movie_order_fulfilment($1, 'awaiting_delivery')", [paidOrder]),
        /already queued/,
      );
      await rpc(db, owner, "select public.admin_set_movie_order_fulfilment($1, 'sent')", [paidOrder]);
      const order = (await db.query("select fulfillment_status, delivered_at from public.movie_shop_orders where id = $1", [paidOrder])).rows[0];
      assert.equal(order.fulfillment_status, "sent");
      assert.ok(order.delivered_at);
      const audits = (await db.query(
        "select count(*)::int as n from public.audit_log where action = 'FULFILMENT' and entity_id = $1",
        [paidOrder],
      )).rows[0].n;
      assert.equal(audits, 2);
    });

    it("blocks fulfilment when rights are no longer confirmed", async () => {
      const order = (await db.query(
        `insert into public.movie_shop_orders (product_id, user_id, customer_email, product_title, product_type, amount_kes, status, test_mode, payment_reference, paid_at)
         values ($1, $2, 'amina@example.com', 'Licensed Title', 'movie', 300, 'paid', false, 'VENUSM-live-0000000000000000000002', now()) returning id`,
        [liveProduct, client],
      )).rows[0].id;
      await db.query("update public.movie_shop_products set rights_confirmed = false where id = $1", [liveProduct]);
      await rejects(
        rpc(db, owner, "select public.admin_set_movie_order_fulfilment($1, 'awaiting_delivery')", [order]),
        /rights are confirmed/,
      );
      await db.query("update public.movie_shop_products set rights_confirmed = true where id = $1", [liveProduct]);
    });
  });

  describe("C. account type selection", () => {
    it("lets an incomplete profile choose client once, then locks it", async () => {
      await rpc(db, googleUser, "update public.profiles set account_type = 'client' where id = $1 and account_type is null", [googleUser]);
      const type = (await db.query("select account_type from public.profiles where id = $1", [googleUser])).rows[0].account_type;
      assert.equal(type, "client");
      await rejects(
        rpc(db, googleUser, "update public.profiles set account_type = 'freelancer' where id = $1", [googleUser]),
        /can only be chosen once/,
      );
    });

    it("still allows name changes", async () => {
      await rpc(db, client, "update public.profiles set first_name = 'Amina W.' where id = $1", [client]);
      const name = (await db.query("select first_name from public.profiles where id = $1", [client])).rows[0].first_name;
      assert.equal(name, "Amina W.");
    });

    it("keeps the Google onboarding RPC working", async () => {
      const second = await createUser(db, { email: "google2@example.com", type: null, provider: "google" });
      await rpc(db, second, "select public.complete_venus_oauth_profile('client')");
      const type = (await db.query("select account_type from public.profiles where id = $1", [second])).rows[0].account_type;
      assert.equal(type, "client");
    });
  });

  describe("D. administrator access to role profiles", () => {
    it("shows client profiles to administrators only", async () => {
      await rpc(db, client, "insert into public.client_profiles (user_id, company_name) values ($1, 'Otieno Studio')", [client]);
      const forOwner = await rpc(db, owner, "select company_name from public.client_profiles where user_id = $1", [client]);
      assert.equal(forOwner.length, 1);
      const forOther = await rpc(db, otherClient, "select company_name from public.client_profiles where user_id = $1", [client]);
      assert.equal(forOther.length, 0);
    });
  });

  describe("RBAC staff permissions", () => {
    let requestId;

    before(async () => {
      requestId = (await db.query(
        `insert into public.quote_requests (user_id, name, email, service, details)
         values ($1, 'Brian Kamau', 'brian@example.com', 'website', 'I need a website for my hardware shop.') returning id`,
        [otherClient],
      )).rows[0].id;
    });

    it("gives staff nothing until an owner grants a permission", async () => {
      const visible = await rpc(db, staff, "select id from public.quote_requests where id = $1", [requestId]);
      assert.equal(visible.length, 0);
      const access = (await rpc(db, staff, "select public.my_staff_access() as a"))[0].a;
      assert.deepEqual(access, { is_owner: false, permissions: [], requires_mfa: false });
    });

    it("only owners can grant, and grants are audited", async () => {
      await rejects(
        rpc(db, staff, "select public.admin_grant_staff_permission('staff@example.com', 'operations.manage')"),
        /Only Venus owners/,
      );
      await rejects(
        rpc(db, staff, "insert into public.staff_permissions (user_id, permission) values ($1, 'finance.manage')", [staff]),
        /permission denied/,
      );
      await rpc(db, owner, "select public.admin_grant_staff_permission('STAFF@example.com', 'operations.manage', 'Handles intake')");
      const visible = await rpc(db, staff, "select id from public.quote_requests where id = $1", [requestId]);
      assert.equal(visible.length, 1);
      const audit = (await db.query("select count(*)::int as n from public.audit_log where action = 'GRANT_PERMISSION'")).rows[0].n;
      assert.equal(audit, 1);
    });

    it("does not let operations staff read payment records", async () => {
      const attempts = await rpc(db, staff, "select id from public.service_quote_payment_attempts");
      assert.equal(attempts.length, 0);
      await rejects(rpc(db, staff, "select public.admin_business_metrics(now() - interval '7 days', now())"), /analytics access/);
    });

    it("removes access for suspended staff and after revocation", async () => {
      await db.query("update public.account_status set is_suspended = true where user_id = $1", [staff]);
      assert.equal((await rpc(db, staff, "select id from public.quote_requests where id = $1", [requestId])).length, 0);
      await db.query("update public.account_status set is_suspended = false where user_id = $1", [staff]);
      await rpc(db, owner, "select public.admin_revoke_staff_permission($1, 'operations.manage')", [staff]);
      assert.equal((await rpc(db, staff, "select id from public.quote_requests where id = $1", [requestId])).length, 0);
    });
  });

  describe("storefront orders", () => {
    let order;

    it("is unavailable to anonymous visitors", async () => {
      await rejects(
        rpc(db, null, "select public.submit_service_order($1::jsonb, $2::jsonb, null)", [JSON.stringify(sampleItems), JSON.stringify(sampleContact)]),
        /permission denied/,
      );
    });

    it("validates packages and requirements on the server", async () => {
      await rejects(
        rpc(db, client, "select public.submit_service_order($1::jsonb, $2::jsonb, null)", [
          JSON.stringify([{ service_key: "website", package: "Platinum", requirements: "A five page company website please." }]),
          JSON.stringify(sampleContact),
        ]),
        /Choose one of the listed packages/,
      );
      await rejects(
        rpc(db, client, "select public.submit_service_order($1::jsonb, $2::jsonb, null)", [
          JSON.stringify([{ service_key: "website", package: "Core", requirements: "too short" }]),
          JSON.stringify(sampleContact),
        ]),
        /at least 20 characters/,
      );
      await rejects(
        rpc(db, client, "select public.submit_service_order($1::jsonb, $2::jsonb, null)", [
          JSON.stringify([{ service_key: "not-a-service", package: "Core", requirements: "A five page company website please." }]),
          JSON.stringify(sampleContact),
        ]),
        /no longer available/,
      );
    });

    it("creates an order with server-side price snapshots and notifications", async () => {
      order = (await rpc(db, client, "select public.submit_service_order($1::jsonb, $2::jsonb, 'Please call after 2pm') as o", [
        JSON.stringify(sampleItems),
        JSON.stringify(sampleContact),
      ]))[0].o;
      assert.match(order.order_number, /^VW-\d{6}-[0-9A-F]{6}$/);
      assert.equal(order.item_count, 2);
      assert.equal(order.indicative_total_kes, 155000);
      const rows = (await db.query(
        "select service, package_name, package_price_kes, billing_period, status from public.quote_requests where order_id = $1 order by service",
        [order.order_id],
      )).rows;
      assert.deepEqual(rows.map((row) => [row.service, row.package_name, row.package_price_kes, row.billing_period, row.status]), [
        ["marketing-seo", "Core", 35000, "monthly", "new"],
        ["website", "Growth", 120000, "one_time", "new"],
      ]);
      const adminNotes = (await db.query("select count(*)::int as n from public.admin_notifications where admin_user_id = $1", [owner])).rows[0].n;
      assert.ok(adminNotes >= 2);
      const mine = await rpc(db, client, "select category, title from public.user_notifications");
      assert.ok(mine.some((row) => row.category === "order"));
    });

    it("rate limits repeated orders", async () => {
      await rejects(
        rpc(db, client, "select public.submit_service_order($1::jsonb, $2::jsonb, null)", [JSON.stringify(sampleItems), JSON.stringify(sampleContact)]),
        /wait a minute/,
      );
    });

    it("keeps orders private to their customer", async () => {
      assert.equal((await rpc(db, otherClient, "select id from public.customer_orders")).length, 0);
      const theirs = (await rpc(db, otherClient, "select public.get_my_service_requests() as r"))[0].r;
      assert.ok(theirs.every((request) => request.order_id === null));
      assert.equal((await rpc(db, client, "select id from public.customer_orders")).length, 1);
    });

    it("does not let the public form forge order snapshots", async () => {
      await rejects(
        rpc(db, null, `insert into public.quote_requests (name, email, service, details, package_price_kes)
                       values ('Mallory', 'm@example.com', 'website', 'Forged package price request text.', 1)`),
        /row-level security|permission denied/,
      );
    });

    it("lets customers cancel only before review starts", async () => {
      await db.query("update public.customer_orders set created_at = now() - interval '2 minutes' where id = $1", [order.order_id]);
      const second = (await rpc(db, client, "select public.submit_service_order($1::jsonb, $2::jsonb, null) as o", [
        JSON.stringify([sampleItems[0]]),
        JSON.stringify(sampleContact),
      ]))[0].o;
      await rpc(db, client, "select public.cancel_my_order($1)", [second.order_id]);
      const cancelled = (await db.query("select status from public.quote_requests where order_id = $1", [second.order_id])).rows;
      assert.deepEqual(cancelled.map((row) => row.status), ["lost"]);
      await rpc(db, owner, "update public.quote_requests set status = 'contacted' where order_id = $1 and service = 'website'", [order.order_id]);
      await rejects(rpc(db, client, "select public.cancel_my_order($1)", [order.order_id]), /already started reviewing/);
    });

    it("respects the owner's order switch", async () => {
      const blocked = await rpc(db, client, "update public.workspace_settings set accept_service_orders = false returning id");
      assert.equal(blocked.length, 0);
      await rpc(db, owner, "update public.workspace_settings set accept_service_orders = false");
      await db.query("update public.customer_orders set created_at = now() - interval '2 minutes' where user_id = $1", [client]);
      await rejects(
        rpc(db, client, "select public.submit_service_order($1::jsonb, $2::jsonb, null)", [JSON.stringify([sampleItems[0]]), JSON.stringify(sampleContact)]),
        /not accepting new service orders/,
      );
      await rpc(db, owner, "update public.workspace_settings set accept_service_orders = true");
      const publicSettings = await rpc(db, null, "select accept_service_orders from public.workspace_settings");
      assert.equal(publicSettings[0].accept_service_orders, true);
    });
  });

  describe("quotations, payments, refunds and the customer workspace", () => {
    let websiteRequest;
    let quoteId;
    let depositId;
    const reference = "VENUSQ-00000000000000000000000000000001";

    before(async () => {
      websiteRequest = (await db.query(
        "select id from public.quote_requests where user_id = $1 and service = 'website' and status = 'contacted' limit 1",
        [client],
      )).rows[0].id;
    });

    it("refuses a payment schedule for unapproved requests", async () => {
      await rejects(
        rpc(db, owner, "insert into public.service_quotes (quote_request_id, total_kes) values ($1, 120000)", [websiteRequest]),
        /accepted quote request/,
      );
    });

    it("notifies the customer when the request is approved and quoted", async () => {
      await rpc(db, owner, "update public.quote_requests set status = 'won' where id = $1", [websiteRequest]);
      quoteId = (await rpc(db, owner, "insert into public.service_quotes (quote_request_id, total_kes) values ($1, 120000) returning id", [websiteRequest]))[0].id;
      const titles = (await rpc(db, client, "select title from public.user_notifications order by created_at")).map((row) => row.title);
      assert.ok(titles.includes("Request approved"));
      assert.ok(titles.includes("Your quotation is ready"));
    });

    it("exposes a customer-safe payment schedule", async () => {
      const requests = (await rpc(db, client, "select public.get_my_service_requests() as r"))[0].r;
      const request = requests.find((item) => item.id === websiteRequest);
      assert.equal(request.quotation.total_kes, 120000);
      assert.deepEqual(request.quotation.installments.map((item) => [item.stage, item.amount_kes, item.status]), [
        ["deposit", 48000, "due"],
        ["completion", 48000, "locked"],
        ["handover", 24000, "locked"],
      ]);
      const serialized = JSON.stringify(requests);
      assert.doesNotMatch(serialized, /token_hash|authorization_url|admin_notes/);
      depositId = request.quotation.installments[0].id;
      const direct = await rpc(db, client, "select id from public.service_quote_installments");
      assert.equal(direct.length, 0, "installment rows (with token hashes) stay hidden from customers");
    });

    it("records a verified payment through the existing state machine", async () => {
      // Simulates what the Paystack verify/webhook Edge Functions do with the service role.
      await db.query(
        `insert into public.service_quote_payment_attempts (installment_id, reference, amount_kes, status, channel, paid_at)
         values ($1, $2, 48000, 'paid', 'card', now())`,
        [depositId, reference],
      );
      await db.query("update public.service_quote_installments set status = 'paid', paid_at = now() where id = $1", [depositId]);
      const quote = (await db.query("select status from public.service_quotes where id = $1", [quoteId])).rows[0];
      assert.equal(quote.status, "in_progress");
      const payments = (await rpc(db, client, "select public.get_my_payments() as p"))[0].p;
      const payment = payments.find((item) => item.reference === reference);
      assert.equal(payment.status, "paid");
      assert.equal(payment.refunded_kes, 0);
      assert.equal((await rpc(db, otherClient, "select public.get_my_payments() as p"))[0].p.length, 0);
    });

    it("lets only finance managers record refunds, capped at the amount paid", async () => {
      await rejects(rpc(db, client, "select public.record_payment_refund($1, 1000, 'Customer request')", [reference]), /finance managers/);
      await rpc(db, owner, "select public.admin_grant_staff_permission('staff@example.com', 'finance.view')");
      await rejects(rpc(db, staff, "select public.record_payment_refund($1, 1000, 'Customer request')", [reference]), /finance managers/);
      await rpc(db, owner, "select public.admin_grant_staff_permission('staff@example.com', 'finance.manage')");
      await rejects(rpc(db, staff, "select public.record_payment_refund($1, 50000, 'Customer request')", [reference]), /cannot exceed/);
      await rpc(db, staff, "select public.record_payment_refund($1, 8000, 'Scope reduced by agreement')", [reference]);
      const payment = (await rpc(db, client, "select public.get_my_payments() as p"))[0].p.find((item) => item.reference === reference);
      assert.equal(payment.refunded_kes, 8000);
      assert.equal(payment.status, "paid", "refunds never rewrite the verified payment state");
    });

    it("cancels pending Movie Shop delivery after a full refund", async () => {
      const product = (await db.query("select id from public.movie_shop_products where slug = 'licensed-title'")).rows[0].id;
      const order = (await db.query(
        `insert into public.movie_shop_orders (product_id, user_id, customer_email, product_title, product_type, amount_kes, status, test_mode, payment_reference, paid_at)
         values ($1, $2, 'amina@example.com', 'Licensed Title', 'movie', 300, 'paid', false, 'VENUSM-live-0000000000000000000003', now()) returning id`,
        [product, client],
      )).rows[0].id;
      await rpc(db, staff, "select public.record_payment_refund('VENUSM-live-0000000000000000000003', 300, 'Title withdrawn')");
      const status = (await db.query("select fulfillment_status from public.movie_shop_orders where id = $1", [order])).rows[0].fulfillment_status;
      assert.equal(status, "cancelled");
      await rejects(
        rpc(db, staff, "select public.record_payment_refund('VENUSM-test-0000000000000000000001', 50, 'Test refund attempt')"),
        /Test-mode payments/,
      );
    });
  });

  describe("project management", () => {
    let projectId;
    let staffTask;
    let freelancerTask;

    it("requires projects.manage to create projects", async () => {
      await rejects(
        rpc(db, staff, "insert into public.projects (name) values ('Unauthorised project')"),
        /row-level security/,
      );
    });

    it("derives the customer from the linked request", async () => {
      await rpc(db, owner, "select public.admin_grant_staff_permission('staff@example.com', 'projects.manage')");
      const request = (await db.query("select id from public.quote_requests where user_id = $1 and status = 'won' limit 1", [client])).rows[0].id;
      projectId = (await rpc(db, staff,
        "insert into public.projects (name, status, quote_request_id, customer_id) values ('Otieno Studio website', 'active', $1, $2) returning id",
        [request, otherClient],
      ))[0].id;
      const project = (await db.query("select customer_id from public.projects where id = $1", [projectId])).rows[0];
      assert.equal(project.customer_id, client);
      const internal = (await rpc(db, staff, "insert into public.projects (name, customer_id) values ('Internal tooling', $1) returning customer_id", [client]))[0];
      assert.equal(internal.customer_id, null);
    });

    it("shows customers only customer-visible milestones", async () => {
      await rpc(db, staff, "insert into public.project_members (project_id, user_id, role) values ($1, $2, 'member')", [projectId, freelancer]);
      staffTask = (await rpc(db, staff,
        "insert into public.project_tasks (project_id, title, customer_visible) values ($1, 'Design approval', true) returning id",
        [projectId],
      ))[0].id;
      freelancerTask = (await rpc(db, staff,
        "insert into public.project_tasks (project_id, title, assignee_id, due_date) values ($1, 'Build contact form', $2, current_date + 3) returning id",
        [projectId, freelancer],
      ))[0].id;
      await rpc(db, staff, "insert into public.project_updates (project_id, body) values ($1, 'Kick-off call complete.')", [projectId]);
      const projects = (await rpc(db, client, "select public.get_my_projects() as p"))[0].p;
      assert.equal(projects.length, 1);
      assert.deepEqual(projects[0].milestones.map((task) => task.title), ["Design approval"]);
      assert.equal(projects[0].task_total, 2);
      assert.equal(projects[0].updates[0].body, "Kick-off call complete.");
      assert.equal((await rpc(db, otherClient, "select public.get_my_projects() as p"))[0].p.length, 0);
    });

    it("lets assignees update only their own task status", async () => {
      const visible = await rpc(db, freelancer, "select id from public.project_tasks where project_id = $1", [projectId]);
      assert.equal(visible.length, 2);
      await rpc(db, freelancer, "select public.update_my_task_status($1, 'done')", [freelancerTask]);
      const task = (await db.query("select status, completed_at from public.project_tasks where id = $1", [freelancerTask])).rows[0];
      assert.equal(task.status, "done");
      assert.ok(task.completed_at);
      await rejects(rpc(db, freelancer, "select public.update_my_task_status($1, 'done')", [staffTask]), /assigned project member/);
      const renamed = await rpc(db, freelancer, "update public.project_tasks set title = 'Renamed' where id = $1 returning id", [freelancerTask]);
      assert.equal(renamed.length, 0);
      const outsider = await rpc(db, otherClient, "select id from public.project_tasks");
      assert.equal(outsider.length, 0);
    });
  });

  describe("analytics, reports and catalogue changes", () => {
    it("reports real revenue and excludes test-mode Movie Shop payments", async () => {
      await rpc(db, owner, "select public.admin_grant_staff_permission('staff@example.com', 'analytics.view')");
      const metrics = (await rpc(db, staff, "select public.admin_business_metrics(now() - interval '7 days', now() + interval '1 minute') as m"))[0].m;
      assert.equal(metrics.revenue.services_kes, 48000);
      assert.equal(metrics.revenue.movie_kes, 900);
      assert.equal(metrics.revenue.refunds_kes, 8300);
      assert.ok(metrics.daily.length >= 7);
      assert.equal(metrics.requests.by_status.won, 1);
    });

    it("gates report kinds by permission", async () => {
      const rows = (await rpc(db, staff, "select public.admin_report_rows('payments', now() - interval '7 days', now() + interval '1 minute') as r"))[0].r;
      assert.ok(rows.some((row) => row.reference === "VENUSQ-00000000000000000000000000000001"));
      assert.ok(rows.every((row) => !String(row.reference).startsWith("VENUSM-test")));
      await rejects(rpc(db, staff, "select public.admin_report_rows('requests', now() - interval '7 days', now())"), /operations access/);
      await rejects(rpc(db, client, "select public.admin_user_directory(null, 10)"), /user directory access/);
    });

    it("audits catalogue price changes with a reason", async () => {
      const website = (await db.query("select * from public.service_catalog where service_key = 'website'")).rows[0];
      const entry = { ...website, packages: website.packages.map((item) => (item.name === "Core" ? { ...item, price_kes: 50000 } : item)) };
      await rejects(rpc(db, staff, "select public.save_service_catalog_entry($1::jsonb, 'Annual price review')", [JSON.stringify(entry)]), /catalogue managers/);
      await rpc(db, owner, "select public.admin_grant_staff_permission('staff@example.com', 'catalogue.manage')");
      await rejects(rpc(db, staff, "select public.save_service_catalog_entry($1::jsonb, 'no')", [JSON.stringify(entry)]), /short reason/);
      const bad = { ...entry, packages: [{ name: "Core", price_kes: 10.5 }] };
      await rejects(rpc(db, staff, "select public.save_service_catalog_entry($1::jsonb, 'Annual price review')", [JSON.stringify(bad)]), /whole-shilling/);
      await rpc(db, staff, "select public.save_service_catalog_entry($1::jsonb, 'Annual price review')", [JSON.stringify(entry)]);
      const audit = (await db.query(
        "select meta from public.audit_log where entity = 'service_catalog' and action = 'UPDATE' order by id desc limit 1",
      )).rows[0].meta;
      assert.equal(audit.reason, "Annual price review");
      assert.equal(audit.old.packages[0].price_kes, 45000);
      assert.equal(audit.new.packages[0].price_kes, 50000);
      await rejects(rpc(db, staff, "delete from public.service_catalog where service_key = 'website' returning id").then((rows) => {
        if (rows.length === 0) throw new Error("row-level security blocked delete");
      }), /row-level security/);
    });
  });
});

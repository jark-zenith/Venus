// Behavioural tests for the admin dashboard additions (request funnel RPC).
// Builds its own in-memory PGlite database from the Supabase stand-ins and
// every repository migration. No network, no Supabase project, no production.

import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDatabase, createUser, rejects, rpc } from "./helpers.mjs";

const DETAILS = "A five page company website with a contact form and a blog.";

async function insertRequest(db, { userId, email, status, daysAgo = 0 }) {
  return (await db.query(
    `insert into public.quote_requests (user_id, name, email, service, details, status, created_at)
     values ($1, 'Amina Otieno', $2, 'website', $3, $4, now() - make_interval(days => $5)) returning id`,
    [userId, email, DETAILS, status, daysAgo],
  )).rows[0].id;
}

async function insertQuotation(db, requestId) {
  return (await db.query(
    "insert into public.service_quotes (quote_request_id, total_kes) values ($1, 120000) returning id",
    [requestId],
  )).rows[0].id;
}

describe("admin request funnel", () => {
  let db;
  let owner;
  let analyst;
  let operations;
  let client;
  const range = "now() - interval '30 days', now() + interval '1 minute'";

  before(async () => {
    db = await createDatabase();
    owner = await createUser(db, { email: "owner@example.com", first: "Venus", last: "Owner" });
    await db.query("insert into public.admin_users (user_id) values ($1)", [owner]);
    analyst = await createUser(db, { email: "analyst@example.com", first: "Ann", last: "Analyst" });
    operations = await createUser(db, { email: "ops@example.com", first: "Otis", last: "Ops" });
    client = await createUser(db, { email: "client@example.com", first: "Amina", last: "Otieno" });
    await rpc(db, owner, "select public.admin_grant_staff_permission('analyst@example.com', 'analytics.view')");
    await rpc(db, owner, "select public.admin_grant_staff_permission('ops@example.com', 'operations.manage')");

    // r1: quoted, deposit verified as paid, project started -> every stage.
    const r1 = await insertRequest(db, { userId: client, email: "r1@example.com", status: "won" });
    const q1 = await insertQuotation(db, r1);
    await db.query(
      "update public.service_quote_installments set status = 'paid', paid_at = now() where service_quote_id = $1 and stage = 'deposit'",
      [q1],
    );
    await db.query("insert into public.projects (name, quote_request_id) values ('Otieno website build', $1)", [r1]);

    // r2: quoted, deposit still due, project created early -> quoted only.
    const r2 = await insertRequest(db, { userId: client, email: "r2@example.com", status: "won" });
    await insertQuotation(db, r2);
    await db.query("insert into public.projects (name, quote_request_id) values ('Early project', $1)", [r2]);

    // r3: new request -> requests only.
    await insertRequest(db, { userId: client, email: "r3@example.com", status: "new" });

    // r4: outside the range -> excluded.
    await insertRequest(db, { userId: client, email: "r4@example.com", status: "new", daysAgo: 100 });

    // r5: approved with a project but no quotation -> requests only.
    const r5 = await insertRequest(db, { userId: client, email: "r5@example.com", status: "won" });
    await db.query("insert into public.projects (name, quote_request_id) values ('Unquoted project', $1)", [r5]);
  });

  it("counts a nested cohort from real rows for analytics staff", async () => {
    const funnel = (await rpc(db, analyst, `select public.admin_request_funnel(${range}) as f`))[0].f;
    assert.equal(funnel.requests, 4);
    assert.equal(funnel.quoted, 2);
    assert.equal(funnel.paid, 1);
    assert.equal(funnel.started, 1);
  });

  it("gives owners the same figures", async () => {
    const funnel = (await rpc(db, owner, `select public.admin_request_funnel(${range}) as f`))[0].f;
    assert.deepEqual([funnel.requests, funnel.quoted, funnel.paid, funnel.started], [4, 2, 1, 1]);
  });

  it("refuses customers, staff without analytics access and anonymous callers", async () => {
    await rejects(rpc(db, client, `select public.admin_request_funnel(${range})`), /analytics access/);
    await rejects(rpc(db, operations, `select public.admin_request_funnel(${range})`), /analytics access/);
    await rejects(rpc(db, null, `select public.admin_request_funnel(${range})`), /permission denied/);
  });

  it("validates the range", async () => {
    await rejects(rpc(db, analyst, "select public.admin_request_funnel(now(), now() - interval '1 day')"), /end of the range/);
    await rejects(rpc(db, analyst, "select public.admin_request_funnel(now() - interval '500 days', now())"), /up to 400 days/);
  });

  it("stops working for suspended staff", async () => {
    await db.query("update public.account_status set is_suspended = true where user_id = $1", [analyst]);
    try {
      await rejects(rpc(db, analyst, `select public.admin_request_funnel(${range})`), /analytics access/);
    } finally {
      await db.query("update public.account_status set is_suspended = false where user_id = $1", [analyst]);
    }
  });
});

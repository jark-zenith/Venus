import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { as, createDatabase, createUser, rejects } from "./helpers.mjs";

describe("Grok Bot handoff access", () => {
  let db;
  let owner;
  let client;

  before(async () => {
    db = await createDatabase();
    owner = await createUser(db, { email: "owner@example.com", first: "Venus", last: "Owner" });
    await db.query("insert into public.admin_users (user_id) values ($1)", [owner]);
    client = await createUser(db, { email: "client@example.com", first: "Amina", last: "Otieno" });
  });

  it("lets an owner admin insert and read a pending handoff", async () => {
    const inserted = await as(db, owner, async () => {
      const result = await db.query(
        `insert into public.grok_handoffs (created_by, admin_email, task, status)
         values ($1, 'owner@example.com', 'Draft a client follow-up', 'pending')
         returning id, status, reply`,
        [owner],
      );
      return result.rows[0];
    });
    assert.equal(inserted.status, "pending");
    assert.equal(inserted.reply, null);

    const rows = await as(db, owner, async () => (await db.query("select id, task from public.grok_handoffs")).rows);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].task, "Draft a client follow-up");
  });

  it("blocks customers and anonymous users from reading or inserting handoffs", async () => {
    const customerRows = await as(db, client, async () => (await db.query("select id from public.grok_handoffs")).rows);
    assert.equal(customerRows.length, 0);
    await rejects(
      as(db, client, () => db.query(
        `insert into public.grok_handoffs (created_by, admin_email, task) values ($1, 'client@example.com', 'Should fail')`,
        [client],
      )),
      /row-level security|permission denied/i,
    );
    await rejects(
      as(db, null, () => db.query("select id from public.grok_handoffs")),
      /permission denied/i,
    );
  });

  it("does not let an owner admin update a Grok Bot reply from the browser role", async () => {
    await rejects(
      as(db, owner, () => db.query("update public.grok_handoffs set status = 'done', reply = 'forged'")),
      /permission denied|row-level security/i,
    );
  });

  it("keeps anonymous table privileges closed", async () => {
    const result = await db.query(`
      select
        has_table_privilege('anon', 'public.grok_handoffs', 'select') as can_select,
        has_table_privilege('anon', 'public.grok_handoffs', 'insert') as can_insert,
        has_table_privilege('anon', 'public.grok_handoffs', 'update') as can_update,
        has_table_privilege('authenticated', 'public.grok_handoffs', 'select') as auth_select,
        has_table_privilege('authenticated', 'public.grok_handoffs', 'insert') as auth_insert,
        has_table_privilege('authenticated', 'public.grok_handoffs', 'update') as auth_update
    `);
    assert.deepEqual(result.rows[0], {
      can_select: false,
      can_insert: false,
      can_update: false,
      auth_select: true,
      auth_insert: true,
      auth_update: false,
    });
  });
});

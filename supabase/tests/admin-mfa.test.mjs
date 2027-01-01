import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDatabase, createUser, rejects, rpc } from "./helpers.mjs";

describe("owner and staff assurance boundaries", () => {
  let db;
  let owner;
  let analyst;
  let customer;
  let otherCustomer;

  before(async () => {
    db = await createDatabase();
    owner = await createUser(db, { email: "owner@example.com" });
    analyst = await createUser(db, { email: "analyst@example.com" });
    customer = await createUser(db, { email: "customer@example.com" });
    otherCustomer = await createUser(db, { email: "other@example.com" });
    await db.query("insert into public.admin_users (user_id) values ($1)", [owner]);
    await rpc(db, owner, "select public.admin_grant_staff_permission('analyst@example.com', 'analytics.view')");
  });

  it("lets a signed-in owner read only their own staff-gate status before MFA", async () => {
    const access = (await rpc(db, owner, "select public.my_staff_access() as access", [], "aal1"))[0].access;
    assert.equal(access.is_owner, true);
    assert.equal(access.requires_mfa, true);
    assert.deepEqual(access.permissions, []);
    assert.equal((await rpc(db, owner, "select private.is_admin() as allowed", [], "aal1"))[0].allowed, false);
    const elevated = (await rpc(db, owner, "select public.my_staff_access() as access", [], "aal2"))[0].access;
    assert.equal(elevated.is_owner, true);
    assert.equal(elevated.requires_mfa, false);
    assert.equal((await rpc(db, owner, "select private.is_admin() as allowed", [], "aal2"))[0].allowed, true);
  });

  it("requires owner MFA before workspace analytics and still denies ordinary accounts", async () => {
    const sql = "select public.admin_request_funnel(now() - interval '7 days', now()) as funnel";
    await rejects(rpc(db, owner, sql, [], "aal1"), /analytics access/);
    const result = (await rpc(db, owner, sql, [], "aal2"))[0].funnel;
    assert.equal(typeof result.requests, "number");
    assert.equal((await rpc(db, owner, "select private.is_admin() as allowed", [], "aal2"))[0].allowed, true);
    await rejects(rpc(db, customer, sql, [], "aal1"), /analytics access/);
  });

  it("requires a staff MFA challenge at AAL1 and permits only their granted scope at AAL2", async () => {
    const staffAccess = (await rpc(db, analyst, "select public.my_staff_access() as access", [], "aal1"))[0].access;
    assert.equal(staffAccess.is_owner, false);
    assert.equal(staffAccess.requires_mfa, true);
    assert.deepEqual(staffAccess.permissions, []);
    const elevatedAccess = (await rpc(db, analyst, "select public.my_staff_access() as access", [], "aal2"))[0].access;
    assert.equal(elevatedAccess.requires_mfa, false);
    assert.deepEqual(elevatedAccess.permissions, ["analytics.view"]);
    const sql = "select public.admin_request_funnel(now() - interval '7 days', now()) as funnel";
    await rejects(rpc(db, analyst, sql, [], "aal1"), /analytics access/);
    const result = (await rpc(db, analyst, sql, [], "aal2"))[0].funnel;
    assert.equal(typeof result.requests, "number");
    await rejects(
      rpc(db, analyst, "select public.admin_grant_staff_permission('customer@example.com', 'finance.view')", [], "aal1"),
      /Only Venus owners/,
    );
  });

  it("does not let an ordinary account read another person's profile at either assurance level", async () => {
    for (const aal of ["aal1", "aal2"]) {
      const rows = await rpc(db, customer, "select id from public.profiles where id = $1", [otherCustomer], aal);
      assert.equal(rows.length, 0);
    }
  });

  it("lets the mapped owner read owner-authorized records only at AAL2", async () => {
    const blockedRows = await rpc(db, owner, "select id from public.profiles where id = $1", [customer], "aal1");
    assert.equal(blockedRows.length, 0);
    const ownerRows = await rpc(db, owner, "select id from public.profiles where id = $1", [customer], "aal2");
    assert.equal(ownerRows.length, 1);
    const staffRows = await rpc(db, analyst, "select id from public.profiles where id = $1", [customer], "aal1");
    assert.equal(staffRows.length, 0);
  });
});

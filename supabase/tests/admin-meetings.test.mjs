// Admin management of Host Meeting rooms: the "meetings.manage" permission and
// the read-only admin RPCs. In-memory PGlite only; no Supabase project is used.

import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDatabase, createUser, rejects, rpc } from "./helpers.mjs";

describe("admin virtual meetings", () => {
  let db;
  let owner;
  let moderator;
  let analyst;
  let host;
  let guest;
  let meetingId;

  before(async () => {
    db = await createDatabase();
    owner = await createUser(db, { email: "owner@example.com" });
    await db.query("insert into public.admin_users (user_id) values ($1)", [owner]);
    moderator = await createUser(db, { email: "mod@example.com" });
    analyst = await createUser(db, { email: "analyst@example.com" });
    host = await createUser(db, { email: "host@example.com", first: "Hana", last: "Host" });
    guest = await createUser(db, { email: null, type: null, anonymous: true });
    await rpc(db, owner, "select public.admin_grant_staff_permission('mod@example.com', 'meetings.manage')");
    await rpc(db, owner, "select public.admin_grant_staff_permission('analyst@example.com', 'analytics.view')");

    meetingId = (await db.query(
      `insert into public.host_meetings
        (code, host_user_id, title, room_id, password_salt, password_hash, host_key_salt, host_key_hash, capacity, status)
       values ('abc-defg-hjk', $1, 'Board review', 'executive-boardroom', decode('00', 'hex'), decode('00', 'hex'), decode('01', 'hex'), decode('01', 'hex'), 8, 'active')
       returning id`,
      [host],
    )).rows[0].id;
    await db.query(
      `insert into public.host_meetings
        (code, host_user_id, title, room_id, password_salt, password_hash, host_key_salt, host_key_hash, capacity, status)
       values ('xyz-abcd-fgh', $1, 'Old sync', 'executive-boardroom', decode('00', 'hex'), decode('00', 'hex'), decode('01', 'hex'), decode('01', 'hex'), 4, 'ended')`,
      [host],
    );
    const hostPart = (await db.query(
      "insert into public.host_meeting_participants (meeting_id, user_id, role, display_name, state) values ($1, $2, 'host', 'Hana', 'admitted') returning id",
      [meetingId, host],
    )).rows[0].id;
    await db.query(
      "insert into public.host_meeting_participants (meeting_id, user_id, role, display_name, state) values ($1, $2, 'guest', 'Visitor', 'waiting')",
      [meetingId, guest],
    );
    await db.query(
      "insert into public.host_meeting_messages (meeting_id, participant_id, kind, payload) values ($1, $2, 'chat', '{\"text\":\"private hello\"}')",
      [meetingId, hostPart],
    );
  });

  it("lets owners grant the new meetings permission and reports it in staff access", async () => {
    const access = (await rpc(db, moderator, "select public.my_staff_access() as a"))[0].a;
    assert.deepEqual(access.permissions, ["meetings.manage"]);
  });

  it("lists meetings with attendance counts for moderators and owners", async () => {
    for (const who of [moderator, owner]) {
      const list = (await rpc(db, who, "select public.admin_host_meetings() as l"))[0].l;
      assert.equal(list.length, 2);
      const board = list.find((m) => m.code === "abc-defg-hjk");
      assert.equal(board.host_email, "host@example.com");
      assert.equal(board.host_name, "Hana Host");
      assert.equal(board.admitted, 1);
      assert.equal(board.waiting, 1);
      assert.equal(board.password_hash, undefined);
    }
  });

  it("filters by status and search text", async () => {
    const ended = (await rpc(db, moderator, "select public.admin_host_meetings('ended') as l"))[0].l;
    assert.deepEqual(ended.map((m) => m.code), ["xyz-abcd-fgh"]);
    const found = (await rpc(db, moderator, "select public.admin_host_meetings(null, 'board') as l"))[0].l;
    assert.deepEqual(found.map((m) => m.code), ["abc-defg-hjk"]);
    await rejects(rpc(db, moderator, "select public.admin_host_meetings('bogus')"), /Unknown meeting status/);
  });

  it("returns meeting detail without chat content", async () => {
    const detail = (await rpc(db, moderator, "select public.admin_host_meeting_detail($1) as d", [meetingId]))[0].d;
    assert.equal(detail.participants.length, 2);
    assert.equal(detail.participants.find((p) => p.role === "guest").guest_account, true);
    assert.equal(detail.chat_messages, 1);
    assert.doesNotMatch(JSON.stringify(detail), /private hello/);
  });

  it("returns in-person state and only the selected meeting's admin audit history", async () => {
    await db.query("update public.host_meetings set in_person = true where id = $1", [meetingId]);
    await db.query(
      "insert into public.audit_log (actor_id, action, entity, entity_id, meta) values ($1, 'ADMIN_START_MEETING', 'host_meetings', $2, '{\"source\":\"test\"}')",
      [owner, meetingId],
    );
    const controls = (await rpc(db, moderator, "select public.admin_host_meeting_controls($1) as c", [meetingId]))[0].c;
    assert.equal(controls.in_person, true);
    assert.equal(controls.audit.length, 1);
    assert.equal(controls.audit[0].action, "ADMIN_START_MEETING");
    assert.equal(controls.audit[0].actor_email, "owner@example.com");
  });

  it("refuses staff without the permission, ordinary users and hosts", async () => {
    for (const who of [analyst, host, guest]) {
      await rejects(rpc(db, who, "select public.admin_host_meetings()"), /virtual meeting access/);
      await rejects(rpc(db, who, "select public.admin_host_meeting_detail($1)", [meetingId]), /virtual meeting access/);
      await rejects(rpc(db, who, "select public.admin_host_meeting_controls($1)", [meetingId]), /virtual meeting access/);
    }
  });

  it("rejects unknown permissions", async () => {
    await rejects(rpc(db, owner, "select public.admin_grant_staff_permission('analyst@example.com', 'meetings.delete')"), /Unknown permission/);
  });
});

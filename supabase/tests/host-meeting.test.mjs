import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDatabase, createUser, rpc, rejects } from "./helpers.mjs";

describe("Host Meeting Supabase schema and access controls", () => {
  let db;
  let host;
  let guest;
  let stranger;
  let adminHost;
  let anonymous;
  let meetingId;
  let hostParticipantId;
  let guestParticipantId;
  let createIntentId;

  before(async () => {
    db = await createDatabase();
    host = await createUser(db, { email: "host@example.com" });
    guest = await createUser(db, { email: "guest@example.com" });
    stranger = await createUser(db, { email: "stranger@example.com" });
    adminHost = await createUser(db, { email: "jarkpruden@gmail.com" });
    await db.query("insert into public.admin_users (user_id) values ($1)", [adminHost]);
    anonymous = await createUser(db, { email: null, type: null, anonymous: true });

    meetingId = (await db.query(
      `insert into public.host_meetings
        (code, host_user_id, title, room_id, password_salt, password_hash, host_key_salt, host_key_hash, capacity)
       values ('abc-defg-hjk', $1, 'Test room', 'executive-boardroom', decode('00', 'hex'), decode('00', 'hex'), decode('01', 'hex'), decode('01', 'hex'), 8)
       returning id`,
      [host],
    )).rows[0].id;
    await db.query("insert into realtime.messages (extension) values ('broadcast'), ('presence')");
    hostParticipantId = (await db.query(
      `insert into public.host_meeting_participants (meeting_id, user_id, role, display_name, state)
       values ($1, $2, 'host', 'Host', 'admitted') returning id`,
      [meetingId, host],
    )).rows[0].id;
    guestParticipantId = (await db.query(
      `insert into public.host_meeting_participants (meeting_id, user_id, role, display_name, state)
       values ($1, $2, 'guest', 'Guest', 'waiting') returning id`,
      [meetingId, guest],
    )).rows[0].id;
    await db.query(
      `insert into public.host_meeting_participants (meeting_id, user_id, role, display_name, state)
       values ($1, $2, 'guest', 'Anonymous guest', 'waiting')`,
      [meetingId, anonymous],
    );
    createIntentId = (await db.query(
      `insert into public.host_meeting_payment_intents
        (user_id, customer_email, plan, hours, amount_minor, currency, reference, return_url, status)
       values ($1, 'host@example.com', 'prepaid', 0.5, 250, 'USD', 'VENUSHM-create-test-reference-0000001',
        'https://venus-work.onrender.com/host-meeting/new', 'paid') returning id`,
      [host],
    )).rows[0].id;
  });

  it("blocks anonymous sessions from meeting records and Realtime, even if a participant row exists", async () => {
    const rows = await db.query("select id from auth.users where is_anonymous = true");
    assert.equal(rows.rows.length, 1);
    const meetings = await rpc(db, anonymous, "select id from public.host_meetings where id = $1", [meetingId]);
    const participants = await rpc(db, anonymous, "select id from public.host_meeting_participants where meeting_id = $1", [meetingId]);
    assert.equal(meetings.length, 0);
    assert.equal(participants.length, 0);
    await rpc(db, anonymous, "select set_config('realtime.topic', $1, false)", ["meeting:" + meetingId + ":events"]);
    const events = await rpc(db, anonymous, "select id from realtime.messages");
    assert.equal(events.length, 0);
  });

  it("restricts meeting and participant records to members", async () => {
    const hostRows = await rpc(db, host, "select id from public.host_meetings where id = $1", [meetingId]);
    assert.equal(hostRows.length, 1);
    const guestRows = await rpc(db, guest, "select id from public.host_meetings where id = $1", [meetingId]);
    assert.equal(guestRows.length, 1);
    const strangerRows = await rpc(db, stranger, "select id from public.host_meetings where id = $1", [meetingId]);
    assert.equal(strangerRows.length, 0);
    // The registered-account RESTRICTIVE policy is ANDed with meeting membership.
    const strangerParticipants = await rpc(db, stranger, "select id from public.host_meeting_participants where meeting_id = $1", [meetingId]);
    assert.equal(strangerParticipants.length, 0, "registered non-participants cannot enumerate another meeting's participants");
    const waitingGuestParticipants = await rpc(db, guest, "select display_name from public.host_meeting_participants where meeting_id = $1 order by role", [meetingId]);
    assert.deepEqual(waitingGuestParticipants.map((p) => p.display_name), ["Guest"]);
    const hostParticipants = await rpc(db, host, "select display_name from public.host_meeting_participants where meeting_id = $1 order by role", [meetingId]);
    assert.deepEqual(hostParticipants.map((p) => p.display_name), ["Guest", "Host"]);
  });

  it("hides password and host-key hash columns from signed-in clients", async () => {
    await rejects(rpc(db, host, "select password_hash from public.host_meetings where id = $1", [meetingId]), /permission denied/);
    await rejects(rpc(db, host, "select host_key_hash from public.host_meetings where id = $1", [meetingId]), /permission denied/);
    await rejects(rpc(db, host, "select password_salt, host_key_salt from public.host_meetings where id = $1", [meetingId]), /permission denied/);
    const visible = await rpc(db, host, "select id, code, title, capacity from public.host_meetings where id = $1", [meetingId]);
    assert.equal(visible.length, 1);
  });

  it("does not allow clients to forge server-owned meeting or participant records", async () => {
    await rejects(
      rpc(db, guest, "insert into public.host_meetings (code, host_user_id, title, room_id, password_salt, password_hash, host_key_salt, host_key_hash, capacity) values ('xyz-abcd-fgh', $1, 'Forged', 'executive-boardroom', decode('00','hex'), decode('00','hex'), decode('01','hex'), decode('01','hex'), 8)", [guest]),
      /permission denied/,
    );
    await rejects(
      rpc(db, guest, "update public.host_meeting_participants set role = 'host' where meeting_id = $1", [meetingId]),
      /permission denied/,
    );
  });

  it("authorizes private Realtime events only for admitted members", async () => {
    const topic = `meeting:${meetingId}:events`;
    await rpc(db, host, "select set_config('realtime.topic', $1, false)", [topic]);
    const allowed = await rpc(db, host, "select id from realtime.messages");
    assert.equal(allowed.length, 1);
    await rpc(db, guest, "select set_config('realtime.topic', $1, false)", [topic]);
    const waiting = await rpc(db, guest, "select id from realtime.messages");
    assert.equal(waiting.length, 0);
    await rpc(db, stranger, "select set_config('realtime.topic', $1, false)", [topic]);
    const blocked = await rpc(db, stranger, "select id from realtime.messages");
    assert.equal(blocked.length, 0);
  });

  it("allows waiting guests to listen for admission on their lobby topic but not join active media channels", async () => {
    await rpc(db, guest, "select set_config('realtime.topic', $1, false)", [`meeting:${meetingId}:lobby:${guestParticipantId}`]);
    const lobby = await rpc(db, guest, "select id from realtime.messages");
    await rpc(db, guest, "select set_config('realtime.topic', $1, false)", [`meeting:${meetingId}:events`]);
    const events = await rpc(db, guest, "select id from realtime.messages");
    await rpc(db, guest, "select set_config('realtime.topic', $1, false)", [`meeting:${meetingId}:signals:${hostParticipantId}`]);
    const signals = await rpc(db, guest, "select id from realtime.messages");
    await rpc(db, guest, "select set_config('realtime.topic', $1, false)", [`meeting:${meetingId}:presence:${hostParticipantId}`]);
    const presence = await rpc(db, guest, "select id from realtime.messages where extension = 'presence'");
    assert.equal(lobby.length, 1);
    assert.equal(events.length, 0);
    assert.equal(signals.length, 0);
    assert.equal(presence.length, 0);
  });

  it("blocks waiting guests from chat, files and other participant user IDs", async () => {
    await db.query(
      `insert into public.host_meeting_messages (meeting_id, participant_id, kind, payload)
       values ($1, $2, 'chat', '{"text":"secret"}')`,
      [meetingId, hostParticipantId],
    );
    await db.query(
      `insert into public.host_meeting_files (meeting_id, participant_id, storage_path, file_name, mime_type, size_bytes)
       values ($1, $2, $3, 'agenda.pdf', 'application/pdf', 1200)`,
      [meetingId, hostParticipantId, meetingId + "/agenda.pdf"],
    );
    await db.query(
      `insert into storage.objects (bucket_id, name) values ('host-meeting-files', $1)`,
      [meetingId + "/agenda.pdf"],
    );
    await db.exec("grant select on storage.objects to authenticated");
    assert.equal((await rpc(db, guest, "select id from public.host_meeting_messages where meeting_id = $1", [meetingId])).length, 0);
    assert.equal((await rpc(db, guest, "select id from public.host_meeting_files where meeting_id = $1", [meetingId])).length, 0);
    assert.equal((await rpc(db, guest, "select user_id from public.host_meeting_participants where meeting_id = $1 and user_id <> $2", [meetingId, guest])).length, 0);
    assert.equal((await rpc(db, guest, "select name from storage.objects where bucket_id = 'host-meeting-files'")).length, 0);
    assert.equal((await rpc(db, host, "select id from public.host_meeting_messages where meeting_id = $1", [meetingId])).length, 1);
    assert.equal((await rpc(db, host, "select name from storage.objects where bucket_id = 'host-meeting-files'")).length, 1);
  });

  it("lets a participant publish only to their own signal topic", async () => {
    const ownTopic = `meeting:${meetingId}:signals:${hostParticipantId}`;
    await rpc(db, host, "select set_config('realtime.topic', $1, false)", [ownTopic]);
    await rpc(db, host, "insert into realtime.messages (extension) values ('broadcast')");
    const otherTopic = `meeting:${meetingId}:signals:${guestParticipantId}`;
    await rpc(db, host, "select set_config('realtime.topic', $1, false)", [otherTopic]);
    await rejects(
      rpc(db, host, "insert into realtime.messages (extension) values ('broadcast')"),
      /row-level security|permission denied/,
    );
  });

  it("lets a participant publish only to their own presence topic", async () => {
    const ownTopic = `meeting:${meetingId}:presence:${hostParticipantId}`;
    await rpc(db, host, "select set_config('realtime.topic', $1, false)", [ownTopic]);
    await rpc(db, host, "insert into realtime.messages (extension) values ('presence')");
    const otherTopic = `meeting:${meetingId}:presence:${guestParticipantId}`;
    await rpc(db, host, "select set_config('realtime.topic', $1, false)", [otherTopic]);
    await rejects(
      rpc(db, host, "insert into realtime.messages (extension) values ('presence')"),
      /row-level security|permission denied/,
    );
  });

  it("atomically creates a room and consumes its paid intent once", async () => {
    const sql = `select public.create_host_meeting(
      $1::uuid, $2::uuid, 'xyz-abcd-fgh', 'Atomic room', 'executive-boardroom',
      decode('00','hex'), decode('01','hex'), decode('02','hex'), decode('03','hex'),
      8, 'golden', 'venus', '', true, 'individual', false, 'prepaid', 0.5
    ) as meeting`;
    const created = (await db.query(sql, [createIntentId, host])).rows[0].meeting;
    assert.equal(created.code, "xyz-abcd-fgh");
    assert.equal(created.host_user_id, host);
    assert.equal(Number(created.billing_hours), 0.5);
    assert.equal(Number(created.billing_amount_minor), 250);
    const intent = await db.query("select status, meeting_id from public.host_meeting_payment_intents where id = $1", [createIntentId]);
    assert.equal(intent.rows[0].status, "consumed");
    assert.equal(intent.rows[0].meeting_id, created.id);
    const hostParticipant = await db.query("select role, seat from public.host_meeting_participants where meeting_id = $1 and user_id = $2", [created.id, host]);
    assert.deepEqual(hostParticipant.rows[0], { role: "host", seat: 0 });
    await rejects(db.query(sql, [createIntentId, host]), /already been used/);
  });

  it("allows only the designated admin account to create a zero-cost meeting without a payment intent", async () => {
    const sql = `select public.create_host_meeting(
      null::uuid, $1::uuid, 'adm-free-abc', 'Admin test room', 'executive-boardroom',
      decode('00','hex'), decode('01','hex'), decode('02','hex'), decode('03','hex'),
      8, 'golden', 'venus', '', true, 'individual', false, 'none', null::numeric
    ) as meeting`;
    const created = (await db.query(sql, [adminHost])).rows[0].meeting;
    assert.equal(created.host_user_id, adminHost);
    assert.equal(created.billing_plan, "none");
    assert.equal(created.billing_hours, null);
    assert.equal(Number(created.billing_amount_minor), 0);
    const participant = await db.query(
      "select role from public.host_meeting_participants where meeting_id = $1 and user_id = $2",
      [created.id, adminHost],
    );
    assert.equal(participant.rows[0].role, "host");
  });

  it("rejects free meeting creation for a non-admin account", async () => {
    const sql = `select public.create_host_meeting(
      null::uuid, $1::uuid, 'nop-free-abc', 'Unauthorized free room', 'executive-boardroom',
      decode('00','hex'), decode('01','hex'), decode('02','hex'), decode('03','hex'),
      8, 'golden', 'venus', '', true, 'individual', false, 'none', null::numeric
    ) as meeting`;
    await rejects(db.query(sql, [stranger]), /Free meeting hosting is restricted/);
  });

  it("restricts payment history to the owner", async () => {
    await db.query(
      `insert into public.host_meeting_payment_intents (user_id, customer_email, plan, hours, amount_minor, currency, reference, return_url)
       values ($1, 'host@example.com', 'prepaid', 1, 500, 'USD', 'VENUSHM-test-reference-0000000000001', 'https://venus-work.onrender.com/host-meeting/new')`,
      [host],
    );
    assert.equal((await rpc(db, host, "select id from public.host_meeting_payment_intents")).length, 2);
    assert.equal((await rpc(db, guest, "select id from public.host_meeting_payment_intents")).length, 0);
  });

  it("keeps the final events channel readable but expires media and presence", async () => {
    await db.query("update public.host_meetings set status = 'active', ends_at = now() - interval '1 second' where id = $1", [meetingId]);
    await rpc(db, host, "select set_config('realtime.topic', $1, false)", [`meeting:${meetingId}:events`]);
    const events = await rpc(db, host, "select id from realtime.messages where extension = 'broadcast'");
    await rpc(db, host, "select set_config('realtime.topic', $1, false)", [`meeting:${meetingId}:signals:${hostParticipantId}`]);
    const signals = await rpc(db, host, "select id from realtime.messages where extension = 'broadcast'");
    await rpc(db, host, "select set_config('realtime.topic', $1, false)", [`meeting:${meetingId}:presence:${hostParticipantId}`]);
    const presence = await rpc(db, host, "select id from realtime.messages where extension = 'presence'");
    assert.ok(events.length > 0, "attendees must receive the final meeting-ended event");
    assert.equal(signals.length, 0);
    assert.equal(presence.length, 0);
  });

  it("keeps meeting uploads in a private, size-limited bucket", async () => {
    const bucket = await db.query("select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'host-meeting-files'");
    assert.equal(bucket.rows[0].public, false);
    assert.equal(Number(bucket.rows[0].file_size_limit), 52428800);
    assert.deepEqual(bucket.rows[0].allowed_mime_types.sort(), [
      "application/pdf", "image/gif", "image/jpeg", "image/png", "image/webp",
      "video/mp4", "video/quicktime", "video/webm",
    ]);
    const video = await db.query(
      `insert into public.host_meeting_files
        (meeting_id, participant_id, storage_path, file_name, mime_type, size_bytes)
       values ($1, $2, $3, 'shared-demo.mp4', 'video/mp4', 1048576)
       returning mime_type`,
      [meetingId, hostParticipantId, meetingId + "/shared-demo.mp4"],
    );
    assert.equal(video.rows[0].mime_type, "video/mp4");
    await rejects(db.query(
      `insert into public.host_meeting_files
        (meeting_id, participant_id, storage_path, file_name, mime_type, size_bytes)
       values ($1, $2, $3, 'too-large.mp4', 'video/mp4', 52428801)`,
      [meetingId, hostParticipantId, meetingId + "/too-large.mp4"],
    ), /violates check constraint/);
  });

  it("blocks removed participants from rejoining until the host re-admits them", async () => {
    await db.query("update public.host_meeting_participants set state = 'removed', left_at = now() where id = $1", [guestParticipantId]);
    await rejects(
      db.query("update public.host_meeting_participants set state = 'waiting', left_at = null where id = $1", [guestParticipantId]),
      /cannot rejoin/,
    );
    const readmitted = (await db.query(
      "select public.readmit_host_meeting_participant($1::uuid, $2::uuid) as person",
      [meetingId, guestParticipantId],
    )).rows[0].person;
    assert.equal(readmitted.state, "waiting");
  });

  it("rejects meeting capacity above 8", async () => {
    await rejects(db.query(
      `insert into public.host_meetings
        (code, host_user_id, title, room_id, password_salt, password_hash, host_key_salt, host_key_hash, capacity)
       values ('cap-over-max', $1, 'Too big', 'executive-boardroom', decode('00','hex'), decode('00','hex'), decode('01','hex'), decode('01','hex'), 14)`,
      [host],
    ), /capacity/);
  });

  it("keeps unused paid intents available and blocks a new metered meeting while an invoice is unpaid", async () => {
    const paid = (await db.query(
      `insert into public.host_meeting_payment_intents
        (user_id, customer_email, plan, hours, amount_minor, currency, provider, reference, return_url, status)
       values ($1, 'host@example.com', 'prepaid', 1, 500, 'USD', 'mpesa', 'VENUSHM-unused-paid-intent-0001',
        'https://venuswork.co.ke/host-meeting/new', 'paid') returning id, meeting_id, status`,
      [host],
    )).rows[0];
    assert.equal(paid.meeting_id, null);
    assert.equal(paid.status, "paid");

    const endedMeeting = (await db.query(
      `insert into public.host_meetings
        (code, host_user_id, title, room_id, password_salt, password_hash, host_key_salt, host_key_hash, capacity, billing_plan, status, started_at, ended_at)
       values ('end-metd-inv', $1, 'Ended metered', 'executive-boardroom', decode('00','hex'), decode('00','hex'), decode('01','hex'), decode('01','hex'), 8, 'metered', 'ended', now() - interval '20 minutes', now())
       returning id`,
      [host],
    )).rows[0].id;
    await db.query(
      `insert into public.host_meeting_payment_intents
        (user_id, customer_email, meeting_id, plan, hours, amount_minor, currency, provider, reference, return_url, status)
       values ($1, 'host@example.com', $2, 'metered', null, 250, 'USD', 'mpesa', 'VENUSHM-unpaid-metered-invoice-01',
        'https://venuswork.co.ke/host-meeting', 'unpaid')`,
      [host, endedMeeting],
    );
    const nextIntent = (await db.query(
      `insert into public.host_meeting_payment_intents
        (user_id, customer_email, plan, hours, amount_minor, currency, provider, reference, return_url, status)
       values ($1, 'host@example.com', 'metered', null, 0, 'USD', 'mpesa', 'VENUSHM-next-metered-intent-0001',
        'https://venuswork.co.ke/host-meeting', 'pending') returning id`,
      [host],
    )).rows[0].id;
    await rejects(db.query(
      `select public.create_host_meeting(
        $1::uuid, $2::uuid, 'nxt-metd-rm', 'Blocked metered', 'executive-boardroom',
        decode('00','hex'), decode('01','hex'), decode('02','hex'), decode('03','hex'),
        8, 'golden', 'venus', '', true, 'individual', false, 'metered', null
      )`,
      [nextIntent, host],
    ), /unpaid metered/);
  });

  it("reconciles stored M-Pesa callbacks and never drops a late success", async () => {
    const intentId = (await db.query(
      `insert into public.host_meeting_payment_intents
        (user_id, customer_email, plan, hours, amount_minor, currency, provider, reference, return_url, status, amount_kes, checkout_request_id)
       values ($1, 'host@example.com', 'prepaid', 1, 500, 'USD', 'mpesa', 'VENUSHM-callback-match-intent-001',
        'https://venuswork.co.ke/host-meeting/new', 'pending', 650, 'ws_CO_EARLYCALLBACK') returning id`,
      [host],
    )).rows[0].id;
    await db.query(
      `insert into public.mpesa_callbacks (checkout_request_id, payload) values ($1, $2::jsonb)`,
      ["ws_CO_EARLYCALLBACK", JSON.stringify({
        Body: { stkCallback: { CheckoutRequestID: "ws_CO_EARLYCALLBACK", ResultCode: 0, ResultDesc: "ok",
          CallbackMetadata: { Item: [{ Name: "Amount", Value: 650 }, { Name: "MpesaReceiptNumber", Value: "RCP123" }] } } },
      })],
    );
    const matched = (await db.query("select public.reconcile_stored_host_meeting_mpesa_callbacks($1) as result", ["ws_CO_EARLYCALLBACK"])).rows[0].result;
    assert.equal(matched.status, "paid");
    const paid = await db.query("select status, mpesa_receipt from public.host_meeting_payment_intents where id = $1", [intentId]);
    assert.equal(paid.rows[0].status, "paid");
    const audits = await db.query("select action from public.audit_log where entity_id = $1 and action = 'PAYMENT_SUCCEEDED'", [intentId]);
    assert.equal(audits.rows.length, 1);

    await db.query("update public.host_meeting_payment_intents set status = 'failed' where id = $1", [intentId]);
    const late = (await db.query(
      "select public.reconcile_host_meeting_mpesa_callback($1, 0, 650, 'RCP999', 'late success') as result",
      ["ws_CO_EARLYCALLBACK"],
    )).rows[0].result;
    assert.equal(late.status, "needs_review");
    const reviewed = await db.query("select status from public.host_meeting_payment_intents where id = $1", [intentId]);
    assert.equal(reviewed.rows[0].status, "needs_review");
    const successAfterFail = await db.query("select action from public.audit_log where entity_id = $1 and action = 'PAYMENT_SUCCEEDED'", [intentId]);
    assert.equal(successAfterFail.rows.length, 1, "late success must not write another PAYMENT_SUCCEEDED row");
  });
});

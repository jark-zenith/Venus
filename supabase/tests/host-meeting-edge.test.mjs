import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const hostMeeting = readFileSync(new URL("../functions/host-meeting/index.ts", import.meta.url), "utf8");
const callback = readFileSync(new URL("../functions/mpesa-callback/index.ts", import.meta.url), "utf8");
const apply = readFileSync(new URL("../functions/_shared/mpesa-apply.ts", import.meta.url), "utf8");
const createPage = readFileSync(new URL("../../src/features/hostmeeting/pages/CreateMeetingPage.tsx", import.meta.url), "utf8");
const paymentPanel = readFileSync(new URL("../../src/features/hostmeeting/billing/PaymentPanel.tsx", import.meta.url), "utf8");
const meetingRoom = readFileSync(new URL("../../src/features/hostmeeting/meeting/MeetingRoom.tsx", import.meta.url), "utf8");

describe("Host Meeting Edge Function and UI safeguards", () => {
  it("lets a signed-in host resume unused or pending payments", () => {
    assert.match(hostMeeting, /action === "open-payments"/);
    assert.match(hostMeeting, /unusedMeetingPayments/);
    assert.match(hostMeeting, /intent\.status === "awaiting_confirmation"/);
    assert.doesNotMatch(hostMeeting, /intent\.status === "paid" \|\| new Date\(intent\.expires_at\)/);
    assert.match(createPage, /api\.openPayments/);
    assert.match(createPage, /resumePayment/);
  });

  it("caps capacity at 8 before payment", () => {
    assert.match(hostMeeting, /MAX_MEETING_CAPACITY = 8/);
    assert.match(createPage, /MAX_MEETING_CAPACITY/);
    assert.match(createPage, /capacity > maxCapacity/);
  });

  it("serves history, files and short-lived signed URLs only to admitted members", () => {
    assert.match(hostMeeting, /participant\.state !== "admitted"/);
    assert.match(hostMeeting, /SIGNED_FILE_URL_SECONDS = 600/);
    assert.match(hostMeeting, /createSignedUrl\(file\.storage_path, SIGNED_FILE_URL_SECONDS\)/);
  });

  it("blocks removed participants from rejoining unless the host re-admits them", () => {
    assert.match(hostMeeting, /existingParticipant\?\.state === "removed"/);
    assert.match(hostMeeting, /readmit_host_meeting_participant/);
    assert.match(meetingRoom, /Re-admit/);
  });

  it("ends metered meetings independently of M-Pesa and records unpaid invoices", () => {
    assert.match(hostMeeting, /status: "unpaid"/);
    assert.match(hostMeeting, /MAX_METERED_MINUTES/);
    assert.match(hostMeeting, /unpaidMeteredInvoice/);
    assert.match(meetingRoom, /End for everyone/);
    assert.doesNotMatch(meetingRoom, /disabled=\{meeting\.billing\.plan === "metered"/);
    assert.match(paymentPanel, /Metered meetings are unavailable until M-Pesa is ready/);
  });

  it("stores every M-Pesa callback and reconciles Host Meeting payments through the database function", () => {
    assert.match(callback, /mpesa_callbacks"\)\.insert/);
    assert.match(callback, /queryStkPush/);
    assert.match(apply, /apply_mpesa_stk_callback/);
    const applySql = readFileSync(new URL("../migrations/20270101170000_mpesa_atomic_apply_vault_cron_and_inflight.sql", import.meta.url), "utf8");
    assert.match(applySql, /reconcile_host_meeting_mpesa_callback/);
    assert.match(hostMeeting, /reconcile_stored_host_meeting_mpesa_callbacks/);
    assert.match(hostMeeting, /queryStkPush/);
    assert.doesNotMatch(callback, /PAYMENT_SUCCEEDED", entity: "host_meeting_payment_intents"/);
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { billedMinutes, costForMinutes, formatDurationMinutes, formatElapsed, formatUsd, prepaidAmount, prepaidMinutesAmount, spendLine, USD_PER_HOUR, MAX_METERED_MINUTES } from "./pricing.ts";
import { MEETING_ROOM_CAPACITY, ROOMS } from "../data/rooms.ts";

describe("pricing", () => {
  it("charges $5 an hour", () => {
    assert.equal(USD_PER_HOUR, 5);
    assert.equal(prepaidAmount(1), 5);
    assert.equal(prepaidAmount(8), 40);
    assert.equal(costForMinutes(60), 5);
    assert.equal(costForMinutes(30), 2.5);
    assert.equal(costForMinutes(1), 0.08);
    assert.equal(costForMinutes(-4), 0);
    assert.equal(prepaidMinutesAmount(1), 0.08);
    assert.equal(prepaidMinutesAmount(15), 1.25);
    assert.equal(prepaidMinutesAmount(23), 1.92);
    assert.equal(prepaidMinutesAmount(24), 2);
    assert.equal(prepaidMinutesAmount(30), 2.5);
    assert.equal(prepaidMinutesAmount(60), 5);
    assert.equal(prepaidMinutesAmount(480), 40);
    assert.equal(formatDurationMinutes(1), "1 minute");
    assert.equal(formatDurationMinutes(30), "30 minutes");
    assert.equal(formatDurationMinutes(60), "1 hour");
    assert.equal(formatDurationMinutes(90), "90 minutes");
  });

  it("bills pay-as-you-go per started minute", () => {
    assert.equal(billedMinutes(0), 0);
    assert.equal(billedMinutes(1), 1);
    assert.equal(billedMinutes(60), 1);
    assert.equal(billedMinutes(61), 2);
  });

  it("formats USD with two decimals", () => {
    assert.equal(formatUsd(5), "$5.00");
    assert.equal(formatUsd(2.5), "$2.50");
    assert.equal(formatUsd(0.083), "$0.08");
  });

  it("formats elapsed time as m:ss and h:mm:ss", () => {
    assert.equal(formatElapsed(0), "0:00");
    assert.equal(formatElapsed(65.9), "1:05");
    assert.equal(formatElapsed(3599), "59:59");
    assert.equal(formatElapsed(3600), "1:00:00");
    assert.equal(formatElapsed(3725), "1:02:05");
  });

  it("spend line shows minutes and cost", () => {
    assert.equal(spendLine(0), "0:00 · $0.00");
    assert.equal(spendLine(125), "2:05 · $0.25");
    assert.equal(spendLine(3600), "1:00:00 · $5.00");
  });

  it("caps meeting capacity and metered duration at the shared limits", () => {
    assert.equal(MEETING_ROOM_CAPACITY, 8);
    assert.equal(ROOMS[0].capacity, MEETING_ROOM_CAPACITY);
    assert.equal(MAX_METERED_MINUTES, 480);
  });
});

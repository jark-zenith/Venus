import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addDays, customRange, presetRange, rangeFromStored } from "./date-range.ts";
import { labelIndices, nearestIndex, niceTicks, relativeChange, tickFormatter } from "./scale.ts";

describe("chart scales", () => {
  it("produces clean ticks that cover the maximum", () => {
    assert.deepEqual(niceTicks(0), [0, 0.25, 0.5, 0.75, 1]);
    assert.deepEqual(niceTicks(9, 4, true), [0, 3, 6, 9]);
    assert.deepEqual(niceTicks(48000), [0, 20000, 40000, 60000]);
    assert.deepEqual(niceTicks(7, 4, true), [0, 2, 4, 6, 8]);
  });

  it("uses one tick style per axis", () => {
    assert.equal(tickFormatter([0, 2500, 5000])(2500), "2,500");
    assert.equal(tickFormatter([0, 20000, 40000])(20000), "20K");
  });

  it("finds the nearest data position", () => {
    assert.equal(nearestIndex(0, 300, 31), 0);
    assert.equal(nearestIndex(300, 300, 31), 30);
    assert.equal(nearestIndex(149, 300, 2, true), 0);
    assert.equal(nearestIndex(151, 300, 2, true), 1);
  });

  it("spaces axis labels and keeps the last one", () => {
    assert.deepEqual(labelIndices(7, 1000), [0, 1, 2, 3, 4, 5, 6]);
    const thirty = labelIndices(30, 300);
    assert.equal(thirty[0], 0);
    assert.equal(thirty[thirty.length - 1], 29);
    assert.ok(thirty.length <= 5);
  });

  it("reports no relative change without a previous figure", () => {
    assert.equal(relativeChange(10, 0), null);
    assert.equal(relativeChange(15, 10), 0.5);
  });
});

describe("dashboard date ranges (Africa/Nairobi)", () => {
  // 15 Dec 2026, 22:30 UTC is already 16 Dec in Nairobi (UTC+3).
  const now = new Date("2026-12-15T22:30:00Z");

  it("builds presets from Nairobi calendar days", () => {
    const week = presetRange("7d", now);
    assert.equal(week.toDay, "2026-12-16");
    assert.equal(week.fromDay, "2026-12-10");
    assert.equal(week.from.toISOString(), "2026-12-09T21:00:00.000Z");
    assert.equal(week.to.getTime(), now.getTime());
    assert.equal(presetRange("mtd", now).fromDay, "2026-12-01");
  });

  it("validates custom ranges and caps the end at now", () => {
    assert.equal(typeof customRange("2026-12-10", "2026-12-01", now), "string");
    assert.equal(typeof customRange("2027-01-01", "2027-01-02", now), "string");
    assert.equal(typeof customRange("2025-01-01", "2026-12-01", now), "string");
    const range = customRange("2026-12-01", "2026-12-31", now);
    assert.ok(typeof range !== "string");
    assert.equal(range.toDay, "2026-12-16");
    assert.equal(range.to.getTime(), now.getTime());
    const past = customRange("2026-11-01", "2026-11-30", now);
    assert.ok(typeof past !== "string");
    assert.equal(past.to.toISOString(), "2026-11-30T21:00:00.000Z");
  });

  it("restores stored ranges and falls back to 30 days", () => {
    assert.equal(rangeFromStored({ preset: "90d" }, now).fromDay, addDays("2026-12-16", -89));
    assert.equal(rangeFromStored({ preset: "custom", fromDay: "bad", toDay: "x" }, now).preset, "30d");
    assert.equal(rangeFromStored(null, now).preset, "30d");
  });
});

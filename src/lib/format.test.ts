// Unit tests for the shared formatting helpers. Run with: npm test
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  billingSuffix,
  formatCalendarDate,
  formatDate,
  formatDateTime,
  formatKES,
  formatKESCompact,
  formatPercent,
  formatPrice,
  initials,
  label,
  nairobiToday,
  relativeTime,
  stageLabels,
} from "./format.ts";

describe("money formatting", () => {
  it("formats whole Kenyan shillings with grouping", () => {
    assert.equal(formatKES(1234567.4), "KES 1,234,567");
    assert.equal(formatKES(null), "KES 0");
    assert.equal(formatKES(-2500), "KES -2,500");
  });

  it("only compacts large amounts", () => {
    assert.equal(formatKESCompact(99999), "KES 99,999");
    assert.equal(formatKESCompact(450000), "KES 450K");
    assert.equal(formatKESCompact(1250000), "KES 1.3M");
  });

  it("marks monthly billing explicitly and leaves one-time prices plain", () => {
    assert.equal(billingSuffix("monthly"), " / month");
    assert.equal(billingSuffix("one_time"), "");
    assert.equal(formatPrice(15000, "monthly"), "KES 15,000 / month");
    assert.equal(formatPrice(15000, null), "KES 15,000");
  });

  it("formats ratios as percentages and refuses non-finite values", () => {
    assert.equal(formatPercent(0.4), "40%");
    assert.equal(formatPercent(0.1234, 1), "12.3%");
    assert.equal(formatPercent(Number.NaN), "—");
    assert.equal(formatPercent(null), "—");
  });
});

describe("dates in Nairobi time", () => {
  it("converts timestamps to East Africa Time", () => {
    assert.equal(formatDate("2026-12-14T22:30:00Z"), "15 Dec 2026");
    assert.equal(formatDateTime("2026-12-14T22:30:00Z"), "15 Dec 2026, 01:30 EAT");
  });

  it("keeps calendar dates on the same day", () => {
    assert.equal(formatCalendarDate("2026-12-15"), "15 Dec 2026");
    assert.equal(formatCalendarDate(null), "—");
  });

  it("returns a dash for missing or invalid values", () => {
    assert.equal(formatDate(null), "—");
    assert.equal(formatDate("not a date"), "—");
    assert.equal(formatDateTime(undefined), "—");
  });

  it("describes relative times", () => {
    const now = new Date("2026-12-15T12:00:00Z");
    assert.equal(relativeTime("2026-12-15T09:00:00Z", now), "3 hours ago");
    assert.equal(relativeTime("2026-12-14T12:00:00Z", now), "yesterday");
    assert.equal(relativeTime("2026-12-15T11:59:40Z", now), "just now");
  });

  it("uses the Nairobi calendar day for today", () => {
    assert.equal(nairobiToday(new Date("2026-12-14T21:30:00Z")), "2026-12-15");
    assert.equal(nairobiToday(new Date("2026-12-14T20:59:00Z")), "2026-12-14");
  });
});

describe("labels", () => {
  it("uses known labels and humanises unknown values", () => {
    assert.equal(label(stageLabels, "deposit"), "Deposit");
    assert.equal(label({}, "review_required"), "Review required");
    assert.equal(label({}, null), "—");
  });

  it("builds initials with a fallback", () => {
    assert.equal(initials(" amina ", "otieno"), "AO");
    assert.equal(initials("", null), "V");
  });
});

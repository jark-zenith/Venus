import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { jobDeadlineError, jobDeadlineMin, jobTitleError } from "./job-submit.ts";

describe("job submit dates", () => {
  it("uses the Nairobi calendar day between midnight and 03:00 EAT", () => {
    // 00:30 in Nairobi is still the previous UTC date.
    assert.equal(jobDeadlineMin(new Date("2026-12-14T21:30:00Z")), "2026-12-15");
    assert.equal(new Date("2026-12-14T21:30:00Z").toISOString().slice(0, 10), "2026-12-14");
  });

  it("rejects a completion date before the Nairobi day", () => {
    const now = new Date("2026-12-14T21:30:00Z");
    assert.equal(jobDeadlineError("2026-12-14", now), "Choose today or a later date in Nairobi time.");
    assert.equal(jobDeadlineError("2026-12-15", now), null);
  });
});

describe("job submit titles", () => {
  it("rejects titles that are only spaces", () => {
    assert.equal(jobTitleError("     "), "Enter a job title with at least 5 characters. Spaces alone are not enough.");
    assert.equal(jobTitleError("  ab  "), "Enter a job title with at least 5 characters. Spaces alone are not enough.");
  });

  it("accepts a trimmed title of at least 5 characters", () => {
    assert.equal(jobTitleError("  Logo redesign  "), null);
  });
});

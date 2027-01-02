import { nairobiToday } from "../../lib/format.ts";

export const JOB_TITLE_MIN = 5;
export const JOB_TITLE_MAX = 140;

/** Earliest completion date a client may pick, using the Nairobi calendar day. */
export function jobDeadlineMin(now: Date = new Date()): string {
  return nairobiToday(now);
}

/** Client-side title check matching the database `char_length(btrim(title))` rule. */
export function jobTitleError(title: string): string | null {
  const trimmed = title.trim();
  if (trimmed.length < JOB_TITLE_MIN) {
    return "Enter a job title with at least 5 characters. Spaces alone are not enough.";
  }
  if (trimmed.length > JOB_TITLE_MAX) {
    return `Keep the job title to ${JOB_TITLE_MAX} characters or fewer.`;
  }
  return null;
}

export function jobDeadlineError(deadline: string, now: Date = new Date()): string | null {
  if (!deadline) return null;
  if (deadline < jobDeadlineMin(now)) {
    return "Choose today or a later date in Nairobi time.";
  }
  return null;
}

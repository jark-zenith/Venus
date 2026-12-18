/**
 * Date ranges for the dashboards, in Africa/Nairobi calendar days.
 * Kenya keeps UTC+03:00 all year (no daylight saving), so day boundaries
 * can be expressed with a fixed offset. Pure module (no imports).
 */

export type RangePreset = "7d" | "30d" | "90d" | "mtd" | "custom";

export interface DateRange {
  preset: RangePreset;
  /** First Nairobi calendar day included (YYYY-MM-DD). */
  fromDay: string;
  /** Last Nairobi calendar day included (YYYY-MM-DD). */
  toDay: string;
  /** Inclusive start instant. */
  from: Date;
  /** Exclusive end instant (never later than now). */
  to: Date;
  label: string;
  comparison: string;
}

export const RANGE_PRESETS: ReadonlyArray<{ value: RangePreset; label: string }> = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "mtd", label: "Month to date" },
  { value: "custom", label: "Custom" },
];

/** Longest range the analytics RPCs accept. */
export const MAX_RANGE_DAYS = 400;

const OFFSET = "+03:00";
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function nairobiDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addDays(day: string, delta: number): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + delta)).toISOString().slice(0, 10);
}

export function startOfDay(day: string): Date {
  return new Date(`${day}T00:00:00${OFFSET}`);
}

export function daysBetween(fromDay: string, toDay: string): number {
  return Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86400000);
}

const labelFormat = new Intl.DateTimeFormat("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function dayLabel(day: string): string {
  return labelFormat.format(new Date(`${day}T00:00:00Z`));
}

export function presetRange(preset: Exclude<RangePreset, "custom">, now: Date = new Date()): DateRange {
  const today = nairobiDay(now);
  const fromDay =
    preset === "mtd" ? `${today.slice(0, 8)}01` : addDays(today, preset === "7d" ? -6 : preset === "30d" ? -29 : -89);
  const label =
    preset === "mtd" ? "Month to date" : preset === "7d" ? "Last 7 days" : preset === "30d" ? "Last 30 days" : "Last 90 days";
  return {
    preset,
    fromDay,
    toDay: today,
    from: startOfDay(fromDay),
    to: now,
    label,
    comparison: preset === "mtd" ? "vs the same number of days before" : `vs the previous ${label.slice(5).toLowerCase()}`,
  };
}

/** Build a custom range, or return a message explaining why it is invalid. */
export function customRange(fromDay: string, toDay: string, now: Date = new Date()): DateRange | string {
  if (!DAY_PATTERN.test(fromDay) || !DAY_PATTERN.test(toDay)) return "Choose a start and an end date.";
  const today = nairobiDay(now);
  if (fromDay > toDay) return "The start date must be on or before the end date.";
  if (fromDay > today) return "The start date cannot be in the future.";
  const end = toDay > today ? today : toDay;
  if (daysBetween(fromDay, end) + 1 > MAX_RANGE_DAYS) return `Choose a range of up to ${MAX_RANGE_DAYS} days.`;
  const endExclusive = startOfDay(addDays(end, 1));
  return {
    preset: "custom",
    fromDay,
    toDay: end,
    from: startOfDay(fromDay),
    to: endExclusive.getTime() > now.getTime() ? now : endExclusive,
    label: fromDay === end ? dayLabel(fromDay) : `${dayLabel(fromDay)} – ${dayLabel(end)}`,
    comparison: "vs the previous period of the same length",
  };
}

export function rangeFromStored(value: unknown, now: Date = new Date()): DateRange {
  if (value && typeof value === "object") {
    const stored = value as { preset?: unknown; fromDay?: unknown; toDay?: unknown };
    if (stored.preset === "custom" && typeof stored.fromDay === "string" && typeof stored.toDay === "string") {
      const range = customRange(stored.fromDay, stored.toDay, now);
      if (typeof range !== "string") return range;
    }
    if (stored.preset === "7d" || stored.preset === "30d" || stored.preset === "90d" || stored.preset === "mtd") {
      return presetRange(stored.preset, now);
    }
  }
  return presetRange("30d", now);
}

/** Short tag for file names, e.g. 2026-12-01_to_2026-12-15. */
export function rangeFileTag(range: Pick<DateRange, "fromDay" | "toDay">): string {
  return `${range.fromDay}_to_${range.toDay}`;
}

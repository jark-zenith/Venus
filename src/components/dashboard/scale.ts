/**
 * Pure helpers for chart scales, ticks and day labels. No imports, so the
 * unit tests can run them directly with Node's type stripping.
 */

/** Round a rough step up to 1, 2, 2.5 or 5 times a power of ten. */
export function niceStep(rough: number): number {
  if (!(rough > 0) || !Number.isFinite(rough)) return 1;
  const exponent = Math.floor(Math.log10(rough));
  const base = 10 ** exponent;
  const fraction = rough / base;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * base;
}

/** Clean axis ticks from zero up to at least `max`. */
export function niceTicks(max: number, count = 4, integer = false): number[] {
  const safeMax = Number.isFinite(max) && max > 0 ? max : 1;
  let step = niceStep(safeMax / Math.max(1, count));
  if (integer) step = Math.max(1, Math.ceil(step));
  const steps = Math.max(1, Math.ceil(safeMax / step - 1e-9));
  return Array.from({ length: steps + 1 }, (_, index) => Number((index * step).toFixed(6)));
}

const fullNumber = new Intl.NumberFormat("en-KE", { maximumFractionDigits: 0 });
const compactNumber = new Intl.NumberFormat("en-KE", { notation: "compact", maximumFractionDigits: 1 });

/**
 * One tick style per axis: values in full below 10,000 (0 / 2,500 / 5,000),
 * compact once the axis reaches 10,000 (0 / 10K / 20K).
 */
export function tickFormatter(ticks: number[]): (value: number) => string {
  const top = ticks.length ? ticks[ticks.length - 1] : 0;
  return top >= 10000 ? (value) => compactNumber.format(value) : (value) => fullNumber.format(value);
}

/** Evenly spaced label indices that fit the available width. */
export function labelIndices(count: number, width: number, minSpacing = 72): number[] {
  if (count <= 0) return [];
  if (count === 1) return [0];
  const maxLabels = Math.max(2, Math.floor(width / minSpacing));
  const step = Math.max(1, Math.ceil((count - 1) / (maxLabels - 1)));
  const indices: number[] = [];
  for (let index = 0; index < count; index += step) indices.push(index);
  const last = count - 1;
  if (indices[indices.length - 1] !== last) {
    // Keep the final label only when it does not crowd the previous one.
    if (last - indices[indices.length - 1] >= step / 2) indices.push(last);
    else indices[indices.length - 1] = last;
  }
  return indices;
}

/** Index of the data position nearest to `offset` along a plot of `width` px. */
export function nearestIndex(offset: number, width: number, count: number, banded = false): number {
  if (count <= 1 || width <= 0) return 0;
  const ratio = Math.min(1, Math.max(0, offset / width));
  const index = banded ? Math.floor(ratio * count) : Math.round(ratio * (count - 1));
  return Math.min(count - 1, Math.max(0, index));
}

function parseDay(day: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

const shortDay = new Intl.DateTimeFormat("en-KE", { day: "numeric", month: "short", timeZone: "UTC" });
const longDay = new Intl.DateTimeFormat("en-KE", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "15 Dec" for a calendar day (YYYY-MM-DD). */
export function formatDayShort(day: string): string {
  const date = parseDay(day);
  return date ? shortDay.format(date) : day;
}

/** "Tue, 15 Dec 2026" for a calendar day (YYYY-MM-DD). */
export function formatDayLong(day: string): string {
  const date = parseDay(day);
  return date ? longDay.format(date) : day;
}

/** Relative change, or null when there is no previous figure to compare. */
export function relativeChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) return null;
  return (current - previous) / Math.abs(previous);
}

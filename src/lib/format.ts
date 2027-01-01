/** Formatting helpers shared by the storefront, workspace and dashboards. */

const kesFormatter = new Intl.NumberFormat("en-KE", { maximumFractionDigits: 0 });
const compactFormatter = new Intl.NumberFormat("en-KE", { notation: "compact", maximumFractionDigits: 1 });
const NAIROBI = "Africa/Nairobi";

export function formatKES(value: number | null | undefined): string {
  return "KES " + kesFormatter.format(Math.round(Number(value ?? 0)));
}

export function formatKESCompact(value: number | null | undefined): string {
  const amount = Number(value ?? 0);
  return "KES " + (Math.abs(amount) >= 100000 ? compactFormatter.format(amount) : kesFormatter.format(Math.round(amount)));
}

export function formatNumber(value: number | null | undefined): string {
  return kesFormatter.format(Number(value ?? 0));
}

export function formatPercent(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return (value * 100).toFixed(digits) + "%";
}

export function billingSuffix(period: string | null | undefined): string {
  return period === "monthly" ? " / month" : "";
}

export function formatPrice(value: number | null | undefined, period?: string | null): string {
  return formatKES(value) + billingSuffix(period);
}

function toDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value: string | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat("en-KE", { dateStyle: "medium", timeZone: NAIROBI }).format(date);
}

export function formatDateTime(value: string | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: NAIROBI }).format(date) + " EAT";
}

/** Date-only values (YYYY-MM-DD) are calendar dates, so format them without a time zone shift. */
export function formatCalendarDate(value: string | null | undefined): string {
  if (!value) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return formatDate(value);
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat("en-KE", { dateStyle: "medium", timeZone: "UTC" }).format(date);
}

export function relativeTime(value: string | Date | null | undefined, now: Date = new Date()): string {
  const date = toDate(value);
  if (!date) return "—";
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  const formatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return formatter.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

/** Today's date in Nairobi as YYYY-MM-DD. */
export function nairobiToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: NAIROBI, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export const requestStatusLabels: Record<string, string> = {
  new: "Received",
  contacted: "In review",
  quoted: "Quotation in preparation",
  won: "Approved",
  lost: "Closed",
};

export const quotationStatusLabels: Record<string, string> = {
  awaiting_deposit: "Awaiting deposit",
  in_progress: "In progress",
  completed: "Work completed",
  handed_over: "Handed over",
  cancelled: "Cancelled",
};

export const installmentStatusLabels: Record<string, string> = {
  locked: "Not yet due",
  due: "Due now",
  link_issued: "Payment link issued",
  pending: "Payment in progress",
  paid: "Paid",
  failed: "Payment not completed",
  review_required: "Under review",
  cancelled: "Cancelled",
};

export const paymentStatusLabels: Record<string, string> = {
  pending: "Pending",
  awaiting_confirmation: "Confirming M-Pesa",
  paid: "Paid",
  failed: "Failed",
  abandoned: "Abandoned",
  review_required: "Under review",
  cancelled: "Cancelled",
};

export const projectStatusLabels: Record<string, string> = {
  planning: "Planning",
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const taskStatusLabels: Record<string, string> = {
  todo: "To do",
  in_progress: "In progress",
  review: "In review",
  done: "Done",
  blocked: "Blocked",
};

export const timelineLabels: Record<string, string> = {
  asap: "As soon as possible",
  "1-month": "Within a month",
  "1-3-months": "1 to 3 months",
  flexible: "Flexible",
};

export const stageLabels: Record<string, string> = {
  deposit: "Deposit",
  completion: "Completion",
  handover: "Handover",
};

export const fulfilmentLabels: Record<string, string> = {
  blocked_pending_rights: "Blocked until rights are confirmed",
  awaiting_delivery: "Awaiting email delivery",
  sent: "Sent by email",
  cancelled: "Cancelled",
};

export function label(map: Record<string, string>, value: string | null | undefined): string {
  if (!value) return "—";
  return map[value] ?? value.replace(/[_-]+/g, " ").replace(/^./, (letter) => letter.toUpperCase());
}

export function initials(first?: string | null, last?: string | null, fallback = "V"): string {
  const value = `${first?.trim()?.[0] ?? ""}${last?.trim()?.[0] ?? ""}`.toUpperCase();
  return value || fallback;
}

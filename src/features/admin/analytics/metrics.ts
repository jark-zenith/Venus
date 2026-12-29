import type { DailyMetric } from "@/lib/admin-api";

export interface PeriodMetric extends DailyMetric {
  label?: string;
  shortLabel?: string;
}

const weekLabel = new Intl.DateTimeFormat("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const weekShort = new Intl.DateTimeFormat("en-KE", { day: "numeric", month: "short", timeZone: "UTC" });
export const WEEKLY_THRESHOLD_DAYS = 120;

export function toWeekly(daily: ReadonlyArray<DailyMetric>): PeriodMetric[] {
  const weeks = new Map<string, PeriodMetric>();
  for (const row of daily) {
    const [year, month, day] = row.day.slice(0, 10).split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    const offset = (date.getUTCDay() + 6) % 7;
    const start = new Date(Date.UTC(year, month - 1, day - offset));
    const key = start.toISOString().slice(0, 10);
    const current = weeks.get(key) ?? {
      day: key, services_kes: 0, movie_kes: 0, shop_kes: 0, meetings_kes: 0, contracts_kes: 0,
      refunds_kes: 0, expenses_kes: 0, gross_kes: 0, net_kes: 0, requests: 0, orders: 0,
      label: `Week of ${weekLabel.format(start)}`, shortLabel: weekShort.format(start),
    };
    current.services_kes += Number(row.services_kes) || 0;
    current.movie_kes += Number(row.movie_kes) || 0;
    current.shop_kes += Number(row.shop_kes) || 0;
    current.meetings_kes += Number(row.meetings_kes) || 0;
    current.contracts_kes += Number(row.contracts_kes) || 0;
    current.refunds_kes += Number(row.refunds_kes) || 0;
    current.expenses_kes += Number(row.expenses_kes) || 0;
    current.gross_kes += Number(row.gross_kes) || 0;
    current.net_kes += Number(row.net_kes) || 0;
    current.requests += Number(row.requests) || 0;
    current.orders += Number(row.orders) || 0;
    weeks.set(key, current);
  }
  return [...weeks.values()].sort((a, b) => a.day.localeCompare(b.day));
}

export function periodRows(daily: ReadonlyArray<DailyMetric>): { rows: PeriodMetric[]; weekly: boolean } {
  if (daily.length > WEEKLY_THRESHOLD_DAYS) return { rows: toWeekly(daily), weekly: true };
  return { rows: daily.map((row) => ({ ...row })), weekly: false };
}

export function collected(row: Pick<DailyMetric, "services_kes" | "movie_kes" | "shop_kes" | "meetings_kes" | "contracts_kes">): number {
  return [row.services_kes, row.movie_kes, row.shop_kes, row.meetings_kes, row.contracts_kes]
    .reduce((sum, value) => sum + (Number(value) || 0), 0);
}

export function share(part: number, whole: number): string {
  if (!whole) return "—";
  const value = (part / whole) * 100;
  return `${value >= 10 || value === 0 ? value.toFixed(0) : value.toFixed(1)}%`;
}

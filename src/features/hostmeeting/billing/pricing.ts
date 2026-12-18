/** Meeting pricing: USD 5 per hour. Pure helpers, shared by the create flow and the host's spend timer. */

export const USD_PER_HOUR = 5;
export const MAX_PREPAID_HOURS = 8;

export type Plan = "prepaid" | "metered";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Price of a prepaid meeting of whole hours. */
export function prepaidAmount(hours: number): number {
  return round2(Math.max(0, Math.round(hours)) * USD_PER_HOUR);
}

/** Cost of a number of minutes at the hourly rate, rounded to cents. */
export function costForMinutes(minutes: number): number {
  return round2(Math.max(0, minutes) * (USD_PER_HOUR / 60));
}

/** Pay-as-you-go is billed per started minute. */
export function billedMinutes(elapsedSeconds: number): number {
  return Math.ceil(Math.max(0, elapsedSeconds) / 60);
}

export function formatUsd(amount: number): string {
  return `$${(Math.round(amount * 100) / 100).toFixed(2)}`;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** `m:ss` under an hour, `h:mm:ss` from an hour up. */
export function formatElapsed(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

/** The host's spend line, `m:ss · $x.xx`, for pay as you go. */
export function spendLine(elapsedSeconds: number): string {
  return `${formatElapsed(elapsedSeconds)} · ${formatUsd(costForMinutes(billedMinutes(elapsedSeconds)))}`;
}

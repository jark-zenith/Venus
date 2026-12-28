import { useEffect, useState } from "react";
import { api, type MeetingBilling } from "../lib/api";
import { billedMinutes, formatDurationMinutes, formatElapsed, formatUsd, spendLine, USD_PER_HOUR } from "./pricing";

/** Used when the server does not send billing (older servers). Shows nothing. */
export const NO_BILLING: MeetingBilling = { plan: "none", hours: null, minutes: null, amountUsd: 0, endsAt: null };

/**
 * Host-only spend readout for the live room.
 * The start time and prepaid end come from the server and are re-read every 10 seconds, so a reconnect
 * or a page reload shows the same numbers. Between reads the display ticks locally every second.
 */
export function HostSpendTimer({ code, initialBilling, initialStartedAt }: { code: string; initialBilling: MeetingBilling; initialStartedAt: number | null }) {
  const [billing, setBilling] = useState(initialBilling);
  const [startedAt, setStartedAt] = useState(initialStartedAt);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let live = true;
    const refresh = async () => {
      try {
        const { meeting } = await api.get(code);
        if (!live) return;
        setBilling(meeting.billing ?? NO_BILLING);
        setStartedAt(meeting.startedAt);
      } catch {
        // Keep showing the last known values while the connection recovers.
      }
    };
    void refresh();
    const poll = window.setInterval(refresh, 10_000);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { live = false; window.clearInterval(poll); window.clearInterval(tick); };
  }, [code]);

  if (billing.plan === "none") return null;

  const elapsed = startedAt ? (now - startedAt) / 1000 : 0;
  let line: string;
  let detail: string;
  if (billing.plan === "prepaid") {
    const endsAt = billing.endsAt;
    if (!startedAt || !endsAt) {
      line = `${formatDurationMinutes(billing.minutes ?? Number(billing.hours ?? 0) * 60)} prepaid`;
      detail = "Time starts when you start the meeting.";
    } else {
      const left = Math.max(0, (endsAt - now) / 1000);
      line = `${formatElapsed(left)} left`;
      detail = `Prepaid until ${new Date(endsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ${formatUsd(billing.amountUsd)} paid`;
    }
  } else {
    line = startedAt ? spendLine(elapsed) : "0:00 · $0.00";
    detail = startedAt
      ? `${billedMinutes(elapsed)} billed ${billedMinutes(elapsed) === 1 ? "minute" : "minutes"} · ${formatUsd(USD_PER_HOUR)} per hour`
      : "Timer starts when you start the meeting.";
  }

  return (
    <div className="pointer-events-none rounded-xl border border-[var(--hq-line)] bg-black/60 px-3.5 py-2.5 text-right backdrop-blur" aria-live="off" data-testid="host-spend">
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--hq-mist)]">Host only · {billing.plan === "prepaid" ? "Prepaid" : "Spend"}</p>
      <p className="mt-0.5 font-mono text-lg tabular-nums text-[var(--hq-paper)]">{line}</p>
      <p className="text-[11px] text-[var(--hq-mist)]">{detail}</p>
    </div>
  );
}

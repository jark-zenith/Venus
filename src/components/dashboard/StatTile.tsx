import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { relativeChange } from "./scale";

export interface StatDelta {
  current: number;
  previous: number;
  /** e.g. "vs the previous 30 days". */
  comparison: string;
  /** Whether an increase is good news (revenue) or bad news (refunds). */
  upIsGood?: boolean;
}

function DeltaLine({ delta }: { delta: StatDelta }) {
  const change = relativeChange(delta.current, delta.previous);
  const direction = delta.current > delta.previous ? "up" : delta.current < delta.previous ? "down" : "flat";
  const good = direction === "flat" ? null : (direction === "up") === (delta.upIsGood ?? true);
  const tone = good === null ? "text-mut" : good ? "text-ok" : "text-er";
  const arrow = direction === "up" ? "▲" : direction === "down" ? "▼" : "■";
  let text: string;
  if (direction === "flat") text = delta.current === 0 ? "No activity in either period" : "No change";
  else if (change === null) text = "New this period (none before)";
  else text = `${direction === "up" ? "+" : "−"}${Math.abs(change * 100).toFixed(Math.abs(change) < 0.1 ? 1 : 0)}%`;
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-1.5 text-xs">
      <span className={cn("inline-flex items-center gap-1 font-semibold", tone)}>
        <span aria-hidden="true" className="text-[9px]">
          {arrow}
        </span>
        <span className="sr-only">{direction === "up" ? "Up" : direction === "down" ? "Down" : "Unchanged"}</span>
        {text}
      </span>
      <span className="text-mut">{delta.comparison}</span>
    </p>
  );
}

/**
 * KPI stat tile: label (sentence case), value (proportional figures), an
 * optional signed delta against a named period (colour = direction x whether
 * up is good, always with an arrow and sign), and an optional footnote.
 */
export function StatTile({
  label,
  value,
  delta,
  footnote,
  className,
}: {
  label: string;
  value: string;
  delta?: StatDelta | null;
  footnote?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 rounded-2xl border border-line bg-surface p-5", className)}>
      <p className="text-sm text-mut">{label}</p>
      <p className="mt-1.5 break-words text-[26px] font-semibold leading-tight tracking-tight text-ink">{value}</p>
      {delta ? <DeltaLine delta={delta} /> : null}
      {footnote ? <div className="mt-2 text-xs leading-relaxed text-mut">{footnote}</div> : null}
    </div>
  );
}

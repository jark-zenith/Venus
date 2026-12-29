import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface TooltipRow {
  label: string;
  value: string;
  /** CSS colour (usually a --viz-* variable) for the line key. Omit for plain rows. */
  keyColor?: string;
}

/**
 * Chart tooltip: values lead, labels follow, series keyed with a short line.
 * Positioned inside a relatively positioned chart container; flips to the left
 * of the pointer near the right edge. Hidden from assistive technology because
 * every value is also in the chart's table view and live region.
 */
export function ChartTooltip({
  x,
  y,
  containerWidth,
  title,
  rows,
  footer,
}: {
  x: number;
  y: number;
  containerWidth: number;
  title: string;
  rows: TooltipRow[];
  footer?: ReactNode;
}) {
  const width = 220;
  const flip = x + 16 + width > containerWidth;
  const left = flip ? Math.max(0, x - 16 - width) : x + 16;
  return (
    <div
      aria-hidden="true"
      className={cn(
        "finance-chart-tooltip pointer-events-none absolute z-10 w-[220px] rounded-xl border border-line bg-surface px-3 py-2.5 text-left shadow-lg",
      )}
      style={{ left, top: Math.max(0, y) }}
    >
      <p className="text-xs text-mut">{title}</p>
      <ul className="mt-1.5 grid gap-1">
        {rows.map((row, index) => (
          <li key={`${row.label}-${index}`} className="flex items-center gap-2">
            {row.keyColor ? <span className="viz-key" style={{ background: row.keyColor }} /> : null}
            <span className={cn("text-sm text-ink", index === 0 ? "font-semibold" : "font-medium")}>{row.value}</span>
            <span className="min-w-0 truncate text-xs text-mut">{row.label}</span>
          </li>
        ))}
      </ul>
      {footer ? <div className="mt-1.5 text-xs text-mut">{footer}</div> : null}
    </div>
  );
}

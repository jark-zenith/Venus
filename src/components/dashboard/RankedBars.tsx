import { useId, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";
import "./charts.css";

export interface BarDatum {
  key: string;
  label: string;
  value: number;
  /** Text printed at the bar end (one number). Defaults to formatValue(value). */
  display?: string;
  /** Extra lines for the hover/focus tooltip (second numbers live here). */
  details?: Array<{ label: string; value: string }>;
  /** CSS colour for this bar, e.g. an ordinal ramp step. Defaults to series slot 1. */
  color?: string;
}

/**
 * Horizontal bars on one baseline: <=24px thick (16px here), 4px rounded data
 * end, square at the baseline, the value printed just past the bar end.
 * One hue for nominal categories; ordered stages may pass ordinal colours.
 * One tab stop for the list; arrow keys move between bars and show the same
 * tooltip as hover. Rows stack the name above the bar on narrow screens.
 */
export function RankedBars({
  items,
  formatValue,
  ariaLabel,
  max,
}: {
  items: ReadonlyArray<BarDatum>;
  formatValue: (value: number) => string;
  ariaLabel: string;
  /** Optional fixed maximum so several lists share one scale. */
  max?: number;
}) {
  const [active, setActive] = useState<number | null>(null);
  const [focusIndex, setFocusIndex] = useState(0);
  const rowRefs = useRef<Array<HTMLLIElement | null>>([]);
  const baseId = useId();
  const highest = max ?? items.reduce((value, item) => Math.max(value, item.value), 0);

  const focusRow = (index: number) => {
    const next = Math.min(items.length - 1, Math.max(0, index));
    setFocusIndex(next);
    setActive(next);
    rowRefs.current[next]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const current = active ?? focusIndex;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") focusRow(current + 1);
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") focusRow(current - 1);
    else if (event.key === "Home") focusRow(0);
    else if (event.key === "End") focusRow(items.length - 1);
    else if (event.key === "Escape") setActive(null);
    else return;
    event.preventDefault();
  };

  return (
    <ul aria-label={ariaLabel} className="viz-root grid gap-1" onKeyDown={onKeyDown} onPointerLeave={() => setActive(null)}>
      {items.map((item, index) => {
        const ratio = highest > 0 ? Math.max(0, item.value) / highest : 0;
        const display = item.display ?? formatValue(item.value);
        const tooltipId = `${baseId}-tip-${index}`;
        const isActive = active === index;
        return (
          <li
            key={item.key}
            ref={(element) => {
              rowRefs.current[index] = element;
            }}
            tabIndex={index === focusIndex ? 0 : -1}
            aria-describedby={item.details?.length ? tooltipId : undefined}
            onPointerEnter={() => setActive(index)}
            onFocus={() => {
              setFocusIndex(index);
              setActive(index);
            }}
            onBlur={() => setActive((current) => (current === index ? null : current))}
            className={cn(
              "viz-plot relative grid items-center gap-x-4 gap-y-1 rounded-lg px-2 py-1.5 sm:grid-cols-[minmax(0,12rem)_1fr]",
              isActive && "viz-row-active",
            )}
          >
            <span className="min-w-0 truncate text-sm text-ink" title={item.label}>
              {item.label}
            </span>
            <span className="flex h-6 min-w-0 items-center border-l border-[var(--viz-baseline)]">
              {ratio > 0 ? (
                <span
                  className="viz-bar block h-4 rounded-r-[4px]"
                  style={{ width: `calc((100% - 6.5rem) * ${ratio.toFixed(4)})`, background: item.color }}
                  aria-hidden="true"
                />
              ) : null}
              <span className="ml-2 whitespace-nowrap text-sm font-semibold text-ink">{display}</span>
            </span>
            {item.details?.length ? (
              <span
                id={tooltipId}
                role="tooltip"
                className={
                  isActive
                    ? "pointer-events-none absolute right-2 top-full z-10 mt-1 grid w-[min(240px,90%)] gap-1 rounded-xl border border-line bg-surface px-3 py-2.5 shadow-lg"
                    : "sr-only"
                }
              >
                <span className="flex items-center gap-2">
                  <span className="viz-key" style={{ background: item.color }} aria-hidden="true" />
                  <span className="text-sm font-semibold text-ink">{display}</span>
                  <span className="min-w-0 truncate text-xs text-mut">{item.label}</span>
                </span>
                {item.details.map((detail) => (
                  <span key={detail.label} className="flex items-center gap-2 pl-5">
                    <span className="text-sm font-medium text-ink">{detail.value}</span>
                    <span className="min-w-0 truncate text-xs text-mut">{detail.label}</span>
                  </span>
                ))}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

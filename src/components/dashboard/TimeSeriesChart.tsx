import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ChartTooltip, type TooltipRow } from "./ChartTooltip";
import { formatDayLong, formatDayShort, labelIndices, nearestIndex, niceTicks, tickFormatter } from "./scale";
import { useElementWidth } from "./useElementWidth";

export interface SeriesPoint {
  /** Calendar day (YYYY-MM-DD) the value belongs to. */
  key: string;
  value: number;
  /** Optional long label for the tooltip (defaults to the formatted day). */
  label?: string;
  /** Optional short axis label (defaults to "15 Dec"). */
  shortLabel?: string;
  /** Extra tooltip rows shown after the main value (e.g. a source breakdown). */
  details?: TooltipRow[];
}

interface TimeSeriesChartProps {
  kind: "area" | "column";
  points: ReadonlyArray<SeriesPoint>;
  seriesLabel: string;
  formatValue: (value: number) => string;
  ariaLabel: string;
  height?: number;
  integer?: boolean;
}

const SERIES = "var(--viz-series-1)";

function columnPath(x0: number, x1: number, yTop: number, yBase: number): string {
  const radius = Math.min(4, (x1 - x0) / 2, yBase - yTop);
  return `M${x0},${yBase}V${yTop + radius}Q${x0},${yTop} ${x0 + radius},${yTop}H${x1 - radius}Q${x1},${yTop} ${x1},${yTop + radius}V${yBase}Z`;
}

/**
 * Single-series time chart drawn in SVG at real pixel size.
 * - area: 2px line with a 10% wash, end marker with a 2px surface ring,
 *   crosshair that snaps to the nearest day;
 * - column: <=24px columns with 4px rounded data ends, square at the
 *   baseline, a 2px surface gap between neighbours and a band highlight.
 * Hover, touch and keyboard (arrow keys, Home, End) show the same tooltip;
 * keyboard moves are also announced through a polite live region.
 */
export function TimeSeriesChart({
  kind,
  points,
  seriesLabel,
  formatValue,
  ariaLabel,
  height = 240,
  integer = false,
}: TimeSeriesChartProps) {
  const [wrapperRef, width] = useElementWidth<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const focused = useRef(false);

  const count = points.length;
  const geometry = useMemo(() => {
    const max = points.reduce((highest, point) => Math.max(highest, point.value), 0);
    const ticks = niceTicks(max, 4, integer);
    const formatTick = tickFormatter(ticks);
    const top = ticks[ticks.length - 1] || 1;
    const longestTick = ticks.reduce((longest, tick) => Math.max(longest, formatTick(tick).length), 1);
    const margin = { top: 24, right: kind === "area" ? 18 : 8, bottom: 28, left: Math.ceil(longestTick * 6.6) + 12 };
    const plotWidth = Math.max(10, width - margin.left - margin.right);
    const plotHeight = Math.max(40, height - margin.top - margin.bottom);
    const baseY = margin.top + plotHeight;
    const band = plotWidth / Math.max(1, count);
    const xOf = (index: number) =>
      kind === "column"
        ? margin.left + band * (index + 0.5)
        : margin.left + (count <= 1 ? plotWidth / 2 : (index / (count - 1)) * plotWidth);
    const yOf = (value: number) => baseY - (Math.max(0, value) / top) * plotHeight;
    return { ticks, formatTick, margin, plotWidth, plotHeight, baseY, band, xOf, yOf, max };
  }, [points, count, width, height, kind, integer]);

  const describe = (index: number) => {
    const point = points[index];
    if (!point) return "";
    const extra = (point.details ?? []).map((row) => `${row.label} ${row.value}`).join(", ");
    return `${point.label ?? formatDayLong(point.key)}: ${seriesLabel} ${formatValue(point.value)}${extra ? `, ${extra}` : ""}`;
  };

  const moveTo = (index: number) => {
    if (count === 0) return;
    const next = Math.min(count - 1, Math.max(0, index));
    setActive(next);
    setAnnouncement(describe(next));
  };

  const onPointer = (event: PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || count === 0) return;
    const offset = event.clientX - rect.left - geometry.margin.left;
    setActive(nearestIndex(offset, geometry.plotWidth, count, kind === "column"));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = active ?? count - 1;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") moveTo(current + (active === null ? 0 : 1));
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") moveTo(current - (active === null ? 0 : 1));
    else if (event.key === "Home") moveTo(0);
    else if (event.key === "End") moveTo(count - 1);
    else if (event.key === "Escape") setActive(null);
    else return;
    event.preventDefault();
  };

  const { ticks, formatTick, margin, plotWidth, baseY, band, xOf, yOf, max } = geometry;
  const labels = labelIndices(count, plotWidth, 68);
  const last = count - 1;
  const barWidth = Math.max(1, Math.min(24, band - 2));
  const maxIndex = points.findIndex((point) => point.value === max && max > 0);

  const linePath =
    kind === "area" && count > 1
      ? points.map((point, index) => `${index ? "L" : "M"}${xOf(index).toFixed(2)},${yOf(point.value).toFixed(2)}`).join("")
      : "";
  const areaPath = linePath ? `${linePath}L${xOf(last).toFixed(2)},${baseY}L${xOf(0).toFixed(2)},${baseY}Z` : "";

  const activePoint = active !== null ? points[active] : undefined;
  const tooltipRows: TooltipRow[] = activePoint
    ? [{ label: seriesLabel, value: formatValue(activePoint.value), keyColor: SERIES }, ...(activePoint.details ?? [])]
    : [];

  return (
    <div
      ref={wrapperRef}
      className="viz-plot relative w-full select-none"
      style={{ height }}
      tabIndex={count ? 0 : -1}
      role="group"
      aria-roledescription="chart"
      aria-label={`${ariaLabel}. Use the left and right arrow keys to read each value.`}
      onKeyDown={onKeyDown}
      onFocus={() => {
        focused.current = true;
        if (active === null) moveTo(last);
      }}
      onBlur={() => {
        focused.current = false;
        setActive(null);
      }}
    >
      {width > 0 && count > 0 ? (
        <svg
          ref={svgRef}
          width={width}
          height={height}
          aria-hidden="true"
          focusable="false"
          className="block overflow-visible"
          style={{ touchAction: "pan-y" }}
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={() => {
            if (!focused.current) setActive(null);
          }}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              {tick > 0 ? (
                <line className="viz-grid-line" x1={margin.left} x2={width - margin.right} y1={Math.round(yOf(tick)) + 0.5} y2={Math.round(yOf(tick)) + 0.5} />
              ) : null}
              <text className="viz-tick" x={margin.left - 8} y={yOf(tick) + 4} textAnchor="end">
                {formatTick(tick)}
              </text>
            </g>
          ))}

          {kind === "column" && active !== null ? (
            <rect className="viz-band-wash" x={margin.left + band * active} y={margin.top} width={band} height={baseY - margin.top} rx={3} />
          ) : null}

          {kind === "area" && areaPath ? (
            <>
              <path className="viz-area" d={areaPath} />
              <path className="viz-line" d={linePath} />
            </>
          ) : null}

          {kind === "column"
            ? points.map((point, index) => {
                if (point.value <= 0) return null;
                const center = xOf(index);
                return (
                  <path key={point.key} className="viz-column" d={columnPath(center - barWidth / 2, center + barWidth / 2, yOf(point.value), baseY)} />
                );
              })
            : null}

          <line className="viz-baseline" x1={margin.left} x2={width - margin.right} y1={Math.round(baseY) + 0.5} y2={Math.round(baseY) + 0.5} />

          {kind === "area" && active !== null ? (
            <line className="viz-crosshair" x1={Math.round(xOf(active)) + 0.5} x2={Math.round(xOf(active)) + 0.5} y1={margin.top} y2={baseY} />
          ) : null}

          {kind === "area" && count > 0 ? (
            <>
              <circle className="viz-marker" cx={xOf(last)} cy={yOf(points[last].value)} r={4} />
              <text
                className="viz-value-label"
                x={xOf(last)}
                y={yOf(points[last].value) - 12 < margin.top - 8 ? yOf(points[last].value) + 20 : yOf(points[last].value) - 12}
                textAnchor="end"
              >
                {formatValue(points[last].value)}
              </text>
            </>
          ) : null}

          {kind === "area" && active !== null && active !== last ? (
            <circle className="viz-marker" cx={xOf(active)} cy={yOf(points[active].value)} r={4} />
          ) : null}

          {kind === "column" && maxIndex >= 0 ? (
            <text className="viz-value-label" x={xOf(maxIndex)} y={yOf(max) - 7} textAnchor={maxIndex === 0 ? "start" : maxIndex === last ? "end" : "middle"}>
              {formatValue(max)}
            </text>
          ) : null}

          {labels.map((index) => {
            const point = points[index];
            const edge = kind === "column" ? band / 2 : 0;
            const anchor = index === 0 ? "start" : index === last ? "end" : "middle";
            const x = index === 0 ? xOf(index) - edge : index === last ? xOf(index) + edge : xOf(index);
            return (
              <text key={point.key} className="viz-tick" x={x} y={baseY + 18} textAnchor={anchor}>
                {point.shortLabel ?? formatDayShort(point.key)}
              </text>
            );
          })}
        </svg>
      ) : null}

      {activePoint && active !== null ? (
        <ChartTooltip
          x={xOf(active)}
          y={margin.top - 8}
          containerWidth={width}
          title={activePoint.label ?? formatDayLong(activePoint.key)}
          rows={tooltipRows}
        />
      ) : null}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}

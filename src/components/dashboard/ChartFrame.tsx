import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { IconChart, IconList } from "@/components/ui/icons";
import { cn } from "@/lib/utils";
import "./charts.css";

/**
 * Chart container: a <figure> with a title, an optional summary figure, and
 * a table-view toggle (the accessible twin of every chart). While data
 * reloads the previous render stays in place at reduced opacity.
 */
export function ChartFrame({
  title,
  description,
  summary,
  table,
  loading = false,
  empty = false,
  emptyTitle = "Nothing to chart yet",
  emptyMessage = "There is no activity in this period.",
  actions,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  summary?: ReactNode;
  table?: ReactNode;
  loading?: boolean;
  empty?: boolean;
  emptyTitle?: string;
  emptyMessage?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);
  const titleId = useId();
  return (
    <figure
      aria-labelledby={titleId}
      aria-busy={loading || undefined}
      className={cn("viz-root m-0 min-w-0 rounded-2xl border border-line bg-surface", className)}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 sm:px-6">
        <div className="min-w-0">
          <h2 id={titleId} className="text-base font-semibold tracking-tight text-ink">
            {title}
          </h2>
          {description ? <div className="mt-1 text-sm text-mut">{description}</div> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          {table && !empty ? (
            <Button variant="secondary" size="sm" aria-pressed={showTable} onClick={() => setShowTable((value) => !value)}>
              {showTable ? <IconChart size={16} /> : <IconList size={16} />}
              {showTable ? "Show chart" : "Show table"}
            </Button>
          ) : null}
        </div>
      </div>
      {summary ? <div className="px-5 pt-3 sm:px-6">{summary}</div> : null}
      <div className={cn("px-5 pb-5 pt-4 transition-opacity duration-200 sm:px-6", loading && "opacity-55")}>
        {empty ? (
          <div className="rounded-xl border border-dashed border-line px-5 py-10 text-center">
            <p className="text-sm font-semibold text-ink">{emptyTitle}</p>
            <div className="mt-1 text-sm text-mut">{emptyMessage}</div>
          </div>
        ) : showTable && table ? (
          table
        ) : (
          children
        )}
      </div>
    </figure>
  );
}

export interface ChartTableColumn<Row> {
  key: string;
  label: string;
  numeric?: boolean;
  render: (row: Row) => ReactNode;
}

/** Plain data table used as the table view of a chart. */
export function ChartTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  footer,
}: {
  caption: string;
  columns: ReadonlyArray<ChartTableColumn<Row>>;
  rows: ReadonlyArray<Row>;
  rowKey: (row: Row, index: number) => string;
  footer?: ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-card text-xs uppercase tracking-wide text-mut">
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" className={cn("px-3 py-2.5 font-semibold", column.numeric && "text-right")}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row, index) => (
            <tr key={rowKey(row, index)}>
              {columns.map((column, columnIndex) =>
                columnIndex === 0 ? (
                  <th key={column.key} scope="row" className="px-3 py-2 font-medium text-ink">
                    {column.render(row)}
                  </th>
                ) : (
                  <td key={column.key} className={cn("px-3 py-2 text-ink", column.numeric && "text-right tabular-nums")}>
                    {column.render(row)}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
        {footer ? <tfoot className="border-t border-line bg-card font-semibold">{footer}</tfoot> : null}
      </table>
    </div>
  );
}

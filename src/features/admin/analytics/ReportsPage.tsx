import { useMemo, useState } from "react";
import { DateRangeFilter, rangeFileTag, useDateRange } from "@/components/dashboard";
import {
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  ErrorState,
  IconDownload,
  IconFile,
  IconRefresh,
  LoadingBlock,
  PageHeader,
  Segmented,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { getReportRows, REPORT_PERMISSIONS, type ReportKind } from "@/lib/admin-api";
import { useAuth } from "@/lib/auth";
import { formatDate, formatDateTime, formatKES, formatNumber } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { RequirePermission } from "../shared/access";
import { buildCsv, columnsFor, downloadCsv, type CsvColumn } from "../shared/csv";

interface ReportDefinition {
  kind: ReportKind;
  label: string;
  description: string;
  columns: CsvColumn[];
}

const REPORTS: ReportDefinition[] = [
  {
    kind: "payments",
    label: "Payments",
    description: "Payment attempts and verified receipts across quotations, Movie Shop, Electronics Shop, host meetings and contracts.",
    columns: [
      { key: "created_at", label: "Started", kind: "timestamp" },
      { key: "paid_at", label: "Paid", kind: "timestamp" },
      { key: "reference", label: "Reference" },
      { key: "source", label: "Source" },
      { key: "customer_email", label: "Customer email" },
      { key: "description", label: "Description" },
      { key: "amount_usd", label: "Amount (USD)", kind: "number" },
      { key: "amount_kes", label: "Original amount (KES)", kind: "number" },
      { key: "status", label: "Status" },
      { key: "channel", label: "Channel" },
      { key: "refunded_kes", label: "Refunded (KES)", kind: "number" },
    ],
  },
  {
    kind: "refunds",
    label: "Refunds",
    description: "Refunds recorded by finance managers after they were processed with the payment provider outside Venus.",
    columns: [
      { key: "refunded_at", label: "Refunded", kind: "timestamp" },
      { key: "payment_reference", label: "Payment reference" },
      { key: "source", label: "Source" },
      { key: "amount_kes", label: "Amount (KES)", kind: "number" },
      { key: "reason", label: "Reason" },
      { key: "provider_reference", label: "Provider refund reference" },
    ],
  },
  {
    kind: "requests",
    label: "Service requests",
    description: "Service requests received in the period, including storefront order items, with contact details and status.",
    columns: [
      { key: "created_at", label: "Received", kind: "timestamp" },
      { key: "order_number", label: "Order" },
      { key: "name", label: "Name" },
      { key: "email", label: "Email" },
      { key: "phone", label: "Phone" },
      { key: "company", label: "Company" },
      { key: "service", label: "Service" },
      { key: "package", label: "Package" },
      { key: "indicative_price_kes", label: "Indicative price (KES)", kind: "number" },
      { key: "billing_period", label: "Billing" },
      { key: "timeline", label: "Timeline" },
      { key: "status", label: "Status" },
    ],
  },
  {
    kind: "projects",
    label: "Projects",
    description: "Projects created in the period with task progress and overdue work.",
    columns: [
      { key: "name", label: "Project" },
      { key: "status", label: "Status" },
      { key: "start_date", label: "Start date" },
      { key: "due_date", label: "Due date" },
      { key: "completed_at", label: "Completed", kind: "timestamp" },
      { key: "created_at", label: "Created", kind: "timestamp" },
      { key: "tasks_total", label: "Tasks", kind: "number" },
      { key: "tasks_done", label: "Tasks done", kind: "number" },
      { key: "tasks_overdue", label: "Tasks overdue", kind: "number" },
    ],
  },
];

const PREVIEW_LIMIT = 50;

export default function ReportsPage() {
  return (
    <RequirePermission anyOf={["finance.view", "operations.manage", "projects.manage"]}>
      <Reports />
    </RequirePermission>
  );
}

function Reports() {
  const { can } = useAuth();
  const available = REPORTS.filter((report) => can(REPORT_PERMISSIONS[report.kind]));
  const [kind, setKind] = useState<ReportKind>(available[0]?.kind ?? "payments");
  const [range, setRange] = useDateRange();
  const report = available.find((item) => item.kind === kind) ?? available[0];
  const rows = useAsync(() => getReportRows(report.kind, range.from, range.to), [report.kind, range.from.getTime(), range.to.getTime()]);
  const columns = useMemo(() => columnsFor(rows.data ?? [], report.columns), [rows.data, report.columns]);
  const data = rows.data ?? [];

  const download = () => {
    downloadCsv(`venus-${report.kind}-${rangeFileTag(range)}.csv`, buildCsv(data, columns));
  };

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Business analytics"
        title="Reports"
        description="Download live records as CSV for accounting and operations. Each report is limited to what your permissions allow, and checked again by the database."
        actions={
          <Button variant="secondary" size="sm" loading={rows.loading} onClick={rows.reload}>
            <IconRefresh size={16} />
            Refresh
          </Button>
        }
      />

      {available.length > 1 ? (
        <Segmented label="Report" value={report.kind} options={available.map((item) => ({ value: item.kind, label: item.label }))} onChange={setKind} />
      ) : null}
      <DateRangeFilter range={range} onChange={setRange} />

      <Card>
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 max-w-2xl">
              <h2 className="text-base font-semibold tracking-tight text-ink">{report.label} report</h2>
              <p className="mt-1 text-sm text-mut">{report.description}</p>
              <p className="mt-1 text-xs text-mut">
                {range.label} · times in Nairobi time (EAT) · amounts in whole KES
              </p>
            </div>
            <Button size="sm" onClick={download} disabled={rows.loading || data.length === 0}>
              <IconDownload size={16} />
              Download CSV
            </Button>
          </div>

          {rows.error ? (
            <ErrorState error={rows.error} onRetry={rows.reload} />
          ) : !rows.data && rows.loading ? (
            <LoadingBlock label="Loading report rows" />
          ) : data.length === 0 ? (
            <EmptyState icon={<IconFile size={22} />} title="No records in this period">
              Choose a longer date range to include more activity.
            </EmptyState>
          ) : (
            <>
              <p className="text-sm text-mut">
                <Badge tone="accent">{formatNumber(data.length)}</Badge> row{data.length === 1 ? "" : "s"}
                {data.length > PREVIEW_LIMIT ? ` · previewing the first ${PREVIEW_LIMIT}; the download includes all of them` : null}
              </p>
              <Table caption={`${report.label} report preview`}>
                <THead>
                  <TR>
                    {report.columns.map((column) => (
                      <TH key={column.key} className={column.kind === "number" ? "text-right" : undefined}>
                        {column.label}
                      </TH>
                    ))}
                  </TR>
                </THead>
                <TBody>
                  {data.slice(0, PREVIEW_LIMIT).map((row, index) => (
                    <TR key={index}>
                      {report.columns.map((column) => (
                        <TD key={column.key} numeric={column.kind === "number"} className={column.kind === "timestamp" ? "whitespace-nowrap" : undefined}>
                          {renderCell(row[column.key], column)}
                        </TD>
                      ))}
                    </TR>
                  ))}
                </TBody>
              </Table>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function renderCell(value: unknown, column: CsvColumn): string {
  if (value === null || value === undefined || value === "") return "—";
  if (column.kind === "timestamp") return formatDateTime(String(value));
  if (column.kind === "number") return column.key.endsWith("_kes") ? formatKES(Number(value)) : formatNumber(Number(value));
  if (/_date$/.test(column.key)) return formatDate(String(value));
  if (CODED_COLUMNS.has(column.key)) return String(value).replace(/_/g, " ");
  return String(value);
}

/** Columns holding code values such as "review_required" that read better with spaces. */
const CODED_COLUMNS = new Set(["status", "source", "billing_period", "timeline", "channel"]);

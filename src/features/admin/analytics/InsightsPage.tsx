import { ChartFrame, ChartTable, DateRangeFilter, RankedBars, StatTile, useDateRange, type BarDatum } from "@/components/dashboard";
import { Button, ErrorState, IconRefresh, LoadingBlock, PageHeader } from "@/components/ui";
import { getBusinessMetrics, type BusinessMetrics, type RequestStatus } from "@/lib/admin-api";
import { formatDateTime, formatKES, formatNumber, label, paymentStatusLabels, projectStatusLabels } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { cn } from "@/lib/utils";
import { RequirePermission } from "../shared/access";
import { REQUEST_STATUS_ORDER, requestStatusAdminLabels } from "../shared/labels";
import { collected, share } from "./metrics";

export default function InsightsPage() {
  return (
    <RequirePermission anyOf={["analytics.view"]}>
      <Insights />
    </RequirePermission>
  );
}

function Insights() {
  const [range, setRange] = useDateRange();
  const metrics = useAsync(() => getBusinessMetrics(range.from, range.to), [range.from.getTime(), range.to.getTime()]);
  const data = metrics.data;
  const refreshing = metrics.loading && Boolean(data);

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Business analytics"
        title="Analytics"
        description="Where revenue comes from, how requests move through the pipeline and how payment attempts end. Live records only."
        actions={
          <Button variant="secondary" size="sm" loading={metrics.loading} onClick={metrics.reload}>
            <IconRefresh size={16} />
            Refresh
          </Button>
        }
      />
      <DateRangeFilter range={range} onChange={setRange} />

      {metrics.error ? <ErrorState error={metrics.error} onRetry={metrics.reload} /> : null}
      {!data && metrics.loading ? <LoadingBlock label="Loading analytics" rows={4} /> : null}

      {data ? (
        <>
          <QuotationTiles data={data} comparison={range.comparison} refreshing={refreshing} />
          <div className="grid gap-6 lg:grid-cols-2">
            <RevenueMix data={data} refreshing={refreshing} />
            <RequestStatuses data={data} refreshing={refreshing} />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <PaymentOutcomes data={data} refreshing={refreshing} />
            <ProjectStatuses data={data} refreshing={refreshing} />
          </div>
          <UserGrowth data={data} refreshing={refreshing} />
          <p className="text-xs text-mut">Figures generated {formatDateTime(data.generated_at)}. Day boundaries use Nairobi time (EAT).</p>
        </>
      ) : null}
    </div>
  );
}

function QuotationTiles({ data, comparison, refreshing }: { data: BusinessMetrics; comparison: string; refreshing: boolean }) {
  const now = collected(data.revenue) - (Number(data.revenue.refunds_kes) || 0);
  const before = collected(data.previous) - (Number(data.previous.refunds_kes) || 0);
  return (
    <section aria-label="Quotation and revenue figures" className={cn("grid gap-4 transition-opacity sm:grid-cols-2 xl:grid-cols-4", refreshing && "opacity-55")}>
      <StatTile
        label="Net collected"
        value={formatKES(now)}
        delta={{ current: now, previous: before, comparison, upIsGood: true }}
        footnote="Verified payments minus refunds recorded in this period"
      />
      <StatTile label="Quotations issued" value={formatNumber(data.quotations.created)} footnote={`${formatNumber(data.quotations.cancelled)} of them cancelled`} />
      <StatTile label="Quoted value" value={formatKES(data.quotations.total_kes)} footnote="Total of quotations issued in this period" />
      <StatTile
        label="Average quotation"
        value={data.quotations.created ? formatKES(data.quotations.average_kes) : "—"}
        footnote="Across quotations issued in this period"
      />
    </section>
  );
}

function RevenueMix({ data, refreshing }: { data: BusinessMetrics; refreshing: boolean }) {
  const total = collected(data.revenue);
  const rows = [
    { key: "services", label: "Service quotations", value: Number(data.revenue.services_kes) || 0 },
    { key: "movie", label: "Movie Shop (live sales)", value: Number(data.revenue.movie_kes) || 0 },
  ];
  const items: BarDatum[] = rows.map((row) => ({ ...row, details: [{ label: "of payments collected", value: share(row.value, total) }] }));
  return (
    <ChartFrame
      title="Revenue by source"
      description="Payments verified by Paystack in this period, split by what was paid for. Test transactions are excluded. Amounts in KES."
      loading={refreshing}
      empty={total === 0}
      emptyTitle="No verified payments in this period"
      table={
        <ChartTable
          caption="Revenue by source, in KES"
          rows={rows}
          rowKey={(row) => row.key}
          columns={[
            { key: "source", label: "Source", render: (row) => row.label },
            { key: "amount", label: "Collected", numeric: true, render: (row) => formatKES(row.value) },
            { key: "share", label: "Share", numeric: true, render: (row) => share(row.value, total) },
          ]}
        />
      }
    >
      <RankedBars items={items} formatValue={formatKES} ariaLabel="Revenue by source" />
    </ChartFrame>
  );
}

function RequestStatuses({ data, refreshing }: { data: BusinessMetrics; refreshing: boolean }) {
  const rows = REQUEST_STATUS_ORDER.map((status: RequestStatus) => ({
    key: status,
    label: requestStatusAdminLabels[status],
    value: Number(data.requests.by_status?.[status]) || 0,
  }));
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  return (
    <ChartFrame
      title="Requests by current status"
      description="Service requests created in this period and where each one stands today, in pipeline order."
      loading={refreshing}
      empty={total === 0}
      emptyTitle="No service requests in this period"
      table={
        <ChartTable
          caption="Service requests by status"
          rows={rows}
          rowKey={(row) => row.key}
          columns={[
            { key: "status", label: "Status", render: (row) => row.label },
            { key: "count", label: "Requests", numeric: true, render: (row) => formatNumber(row.value) },
            { key: "share", label: "Share", numeric: true, render: (row) => share(row.value, total) },
          ]}
        />
      }
    >
      <RankedBars
        items={rows.map((row) => ({ ...row, details: [{ label: "of requests", value: share(row.value, total) }] }))}
        formatValue={formatNumber}
        ariaLabel="Requests by status"
      />
    </ChartFrame>
  );
}

const PAYMENT_ORDER = ["paid", "pending", "review_required", "failed", "abandoned"] as const;

function PaymentOutcomes({ data, refreshing }: { data: BusinessMetrics; refreshing: boolean }) {
  const rows = PAYMENT_ORDER.map((status) => ({ key: status, label: label(paymentStatusLabels, status), value: Number(data.payments?.[status]) || 0 }));
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  return (
    <ChartFrame
      title="Payment attempts by outcome"
      description="Service quotation checkouts started in this period and how they ended. Only Paystack-verified attempts count as paid."
      loading={refreshing}
      empty={total === 0}
      emptyTitle="No payment attempts in this period"
      table={
        <ChartTable
          caption="Payment attempts by outcome"
          rows={rows}
          rowKey={(row) => row.key}
          columns={[
            { key: "status", label: "Outcome", render: (row) => row.label },
            { key: "count", label: "Attempts", numeric: true, render: (row) => formatNumber(row.value) },
            { key: "share", label: "Share", numeric: true, render: (row) => share(row.value, total) },
          ]}
        />
      }
    >
      <RankedBars
        items={rows.map((row) => ({ ...row, details: [{ label: "of attempts", value: share(row.value, total) }] }))}
        formatValue={formatNumber}
        ariaLabel="Payment attempts by outcome"
      />
    </ChartFrame>
  );
}

const PROJECT_ORDER = ["planning", "active", "on_hold", "completed", "cancelled"] as const;

function ProjectStatuses({ data, refreshing }: { data: BusinessMetrics; refreshing: boolean }) {
  const rows = PROJECT_ORDER.map((status) => ({ key: status, label: label(projectStatusLabels, status), value: Number(data.projects?.[status]) || 0 }));
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const overdue = Number(data.projects.overdue_tasks) || 0;
  return (
    <ChartFrame
      title="Projects by status"
      description={`All projects today, not limited to the date range. ${formatNumber(overdue)} open task${overdue === 1 ? " is" : "s are"} past due.`}
      loading={refreshing}
      empty={total === 0}
      emptyTitle="No projects yet"
      emptyMessage="Projects are created in Project management once a request is won."
      table={
        <ChartTable
          caption="Projects by status"
          rows={rows}
          rowKey={(row) => row.key}
          columns={[
            { key: "status", label: "Status", render: (row) => row.label },
            { key: "count", label: "Projects", numeric: true, render: (row) => formatNumber(row.value) },
          ]}
        />
      }
    >
      <RankedBars items={rows} formatValue={formatNumber} ariaLabel="Projects by status" />
    </ChartFrame>
  );
}

function UserGrowth({ data, refreshing }: { data: BusinessMetrics; refreshing: boolean }) {
  const rows = [
    { key: "clients", label: "Clients", value: Number(data.users.new_clients) || 0 },
    { key: "freelancers", label: "Freelancers", value: Number(data.users.new_freelancers) || 0 },
    { key: "unassigned", label: "Account type not chosen yet", value: Number(data.users.new_unassigned) || 0 },
  ];
  return (
    <ChartFrame
      title="New accounts by type"
      description={`Accounts created in this period. Venus has ${formatNumber(data.users.total)} accounts in total.`}
      loading={refreshing}
      empty={!data.users.new_total}
      emptyTitle="No new accounts in this period"
      table={
        <ChartTable
          caption="New accounts by type"
          rows={rows}
          rowKey={(row) => row.key}
          columns={[
            { key: "type", label: "Account type", render: (row) => row.label },
            { key: "count", label: "New accounts", numeric: true, render: (row) => formatNumber(row.value) },
            { key: "share", label: "Share", numeric: true, render: (row) => share(row.value, data.users.new_total) },
          ]}
        />
      }
    >
      <RankedBars items={rows} formatValue={formatNumber} ariaLabel="New accounts by type" />
    </ChartFrame>
  );
}

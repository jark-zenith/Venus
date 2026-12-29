import { ChartFrame, ChartTable, DateRangeFilter, RankedBars, StatTile, TimeSeriesChart, formatDayLong, useDateRange, type BarDatum, type SeriesPoint } from "@/components/dashboard";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, ErrorState, IconAlert, IconCheck, IconRefresh, LoadingBlock, PageHeader } from "@/components/ui";
import { getAdminFinanceReport, getBusinessMetrics, getRequestFunnel, type AdminFinanceReport, type BusinessMetrics, type RequestFunnel } from "@/lib/admin-api";
import { FeatureUnavailableError } from "@/lib/errors";
import { formatDateTime, formatKES, formatNumber } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { cn } from "@/lib/utils";
import { RequirePermission } from "../shared/access";
import { collected, periodRows, share } from "./metrics";

const formatUSD = (value: number | null | undefined) => value == null ? "USD pending" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
const formatUSDCompact = (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(value);

export default function DashboardPage() {
  return (
    <RequirePermission anyOf={["analytics.view"]}>
      <BusinessDashboard />
    </RequirePermission>
  );
}

function BusinessDashboard() {
  const [range, setRange] = useDateRange();
  const deps = [range.from.getTime(), range.to.getTime()];
  const metrics = useAsync(() => getBusinessMetrics(range.from, range.to), deps);
  const finance = useAsync(() => getAdminFinanceReport(range.from, range.to), deps);
  const funnel = useAsync(() => getRequestFunnel(range.from, range.to), deps);
  const data = metrics.data;
  const refreshing = (metrics.loading && Boolean(data)) || (finance.loading && Boolean(finance.data));

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Business analytics"
        title="Dashboard"
        description="Verified Venus revenue is reported in USD using transaction-date FX snapshots. Original KES amounts remain available for reconciliation; service requests and orders are shown from live records."
        actions={
          <Button
            variant="secondary"
            size="sm"
            loading={metrics.loading || finance.loading}
            onClick={() => {
              metrics.reload();
              finance.reload();
              funnel.reload();
            }}
          >
            <IconRefresh size={16} />
            Refresh
          </Button>
        }
      />

      <DateRangeFilter range={range} onChange={setRange} />

      {metrics.error ? <ErrorState error={metrics.error} onRetry={metrics.reload} /> : null}
      {finance.error ? <ErrorState error={finance.error} onRetry={finance.reload} /> : null}
      {!data && metrics.loading ? <LoadingBlock label="Loading business figures" rows={4} /> : null}

      {data ? (
        <>
          <KpiRow data={data} finance={finance.data} comparison={range.comparison} refreshing={refreshing} />
          <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <RevenueChart finance={finance.data} refreshing={refreshing || finance.loading} />
            <RightNow data={data} />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <RequestsChart data={data} refreshing={refreshing} />
            {funnel.error instanceof FeatureUnavailableError ? null : funnel.error ? (
              <ErrorState error={funnel.error} onRetry={funnel.reload} />
            ) : (
              <FunnelChart funnel={funnel.data} refreshing={funnel.loading} />
            )}
          </div>
          <ServicesChart data={data} refreshing={refreshing} />
          <p className="text-xs text-mut">Figures generated {formatDateTime(data.generated_at)}. Day boundaries use Nairobi time (EAT).</p>
        </>
      ) : null}
    </div>
  );
}

function KpiRow({ data, finance, comparison, refreshing }: { data: BusinessMetrics; finance: AdminFinanceReport | undefined; comparison: string; refreshing: boolean }) {
  const collectedNow = collected(data.revenue);
  return (
    <section aria-labelledby="kpi-heading" className={cn("transition-opacity", refreshing && "opacity-55")}>
      <h2 id="kpi-heading" className="sr-only">
        Key figures for the selected period
      </h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Payments collected (USD)"
          value={formatUSD(finance?.summary.gross_revenue_usd)}
          footnote={
            <>
              {formatNumber(data.revenue.paid_count)} verified payments · original KES {formatKES(collectedNow)} · refunds {formatUSD(finance?.summary.refunds_usd)}
            </>
          }
        />
        <StatTile
          label="Service requests"
          value={formatNumber(data.requests.total)}
          delta={{ current: data.requests.total, previous: data.previous.requests, comparison, upIsGood: true }}
          footnote={`${formatNumber(data.requests.from_orders)} came from storefront orders`}
        />
        <StatTile
          label="Orders submitted"
          value={formatNumber(data.orders.total)}
          delta={{ current: data.orders.total, previous: data.previous.orders, comparison, upIsGood: true }}
          footnote={`${formatNumber(data.orders.cancelled)} cancelled · indicative value ${formatKES(data.orders.indicative_kes)}`}
        />
        <StatTile
          label="New accounts"
          value={formatNumber(data.users.new_total)}
          delta={{ current: data.users.new_total, previous: data.previous.new_users, comparison, upIsGood: true }}
          footnote={`${formatNumber(data.users.new_clients)} clients · ${formatNumber(data.users.new_freelancers)} freelancers · ${formatNumber(data.users.new_unassigned)} not chosen yet`}
        />
      </div>
    </section>
  );
}

function RevenueChart({ finance, refreshing }: { finance: AdminFinanceReport | undefined; refreshing: boolean }) {
  const rows = finance?.daily ?? [];
  const unit = finance?.range.bucket === "week" ? "week" : "day";
  const points: SeriesPoint[] = rows.map((row, index) => {
    const day = String(row.day ?? index);
    return {
      key: day,
      label: day,
      shortLabel: day.length >= 10 ? day.slice(5) : day,
      value: Number(row.gross_usd ?? 0),
      details: [
        { label: "Service quotations", value: formatUSD(Number(row.services_usd ?? 0)) },
        { label: "Movie Shop", value: formatUSD(Number(row.movie_usd ?? 0)) },
        { label: "Electronics Shop", value: formatUSD(Number(row.shop_usd ?? 0)) },
        { label: "Host meetings", value: formatUSD(Number(row.meetings_usd ?? 0)) },
        { label: "Contracts", value: formatUSD(Number(row.contracts_usd ?? 0)) },
        { label: "Refunds recorded", value: formatUSD(Number(row.refunds_usd ?? 0)) },
        { label: "Expenses recorded", value: formatUSD(Number(row.expenses_usd ?? 0)) },
      ],
    };
  });
  const empty = points.every((point) => point.value === 0);
  const caption = `Payments collected per ${unit}, in USD`;
  return (
    <ChartFrame
      title={`Payments collected per ${unit}`}
      description="Verified service, Movie Shop, Electronics Shop, meeting and contract payments, converted at transaction-date FX rates. Refunds and recorded expenses are shown separately."
      loading={refreshing}
      empty={empty}
      emptyTitle="No verified payments in this period"
      emptyMessage="Payments appear here once provider confirmation is recorded."
      table={
        <ChartTable
          caption={caption}
          rows={rows}
          rowKey={(row) => String(row.day)}
          columns={[
            { key: "day", label: unit === "week" ? "Week" : "Day", render: (row) => String(row.day) },
            { key: "services", label: "Service quotations", numeric: true, render: (row) => formatUSD(Number(row.services_usd ?? 0)) },
            { key: "movie", label: "Movie Shop", numeric: true, render: (row) => formatUSD(Number(row.movie_usd ?? 0)) },
            { key: "shop", label: "Electronics Shop", numeric: true, render: (row) => formatUSD(Number(row.shop_usd ?? 0)) },
            { key: "meetings", label: "Meetings", numeric: true, render: (row) => formatUSD(Number(row.meetings_usd ?? 0)) },
            { key: "contracts", label: "Contracts", numeric: true, render: (row) => formatUSD(Number(row.contracts_usd ?? 0)) },
            { key: "gross", label: "Gross collected", numeric: true, render: (row) => formatUSD(Number(row.gross_usd ?? 0)) },
            { key: "refunds", label: "Refunds", numeric: true, render: (row) => formatUSD(Number(row.refunds_usd ?? 0)) },
            { key: "expenses", label: "Expenses", numeric: true, render: (row) => formatUSD(Number(row.expenses_usd ?? 0)) },
            { key: "net", label: "Net", numeric: true, render: (row) => formatUSD(Number(row.net_usd ?? 0)) },
          ]}
        />
      }
    >
      <TimeSeriesChart kind="area" points={points} seriesLabel="Collected (USD)" formatValue={formatUSDCompact} ariaLabel={`Payments collected per ${unit}`} />
    </ChartFrame>
  );
}

function RequestsChart({ data, refreshing }: { data: BusinessMetrics; refreshing: boolean }) {
  const { rows, weekly } = periodRows(data.daily);
  const unit = weekly ? "week" : "day";
  const points: SeriesPoint[] = rows.map((row) => ({
    key: row.day,
    label: row.label,
    shortLabel: row.shortLabel,
    value: row.requests,
    details: [{ label: "Storefront orders", value: formatNumber(row.orders) }],
  }));
  return (
    <ChartFrame
      title={`Service requests per ${unit}`}
      description="Every request received, from the quote form and from storefront orders (one request per ordered service)."
      loading={refreshing}
      empty={points.every((point) => point.value === 0)}
      emptyTitle="No service requests in this period"
      table={
        <ChartTable
          caption={`Service requests and orders per ${unit}`}
          rows={rows}
          rowKey={(row) => row.day}
          columns={[
            { key: "day", label: weekly ? "Week" : "Day", render: (row) => row.label ?? formatDayLong(row.day) },
            { key: "requests", label: "Requests", numeric: true, render: (row) => formatNumber(row.requests) },
            { key: "orders", label: "Orders", numeric: true, render: (row) => formatNumber(row.orders) },
          ]}
        />
      }
    >
      <TimeSeriesChart kind="column" integer points={points} seriesLabel="Requests" formatValue={formatNumber} ariaLabel={`Service requests per ${unit}`} />
    </ChartFrame>
  );
}

const FUNNEL_COLORS = ["var(--viz-ordinal-1)", "var(--viz-ordinal-2)", "var(--viz-ordinal-3)", "var(--viz-ordinal-4)"];

function FunnelChart({ funnel, refreshing }: { funnel: RequestFunnel | undefined; refreshing: boolean }) {
  if (!funnel) {
    return (
      <Card>
        <CardContent>
          <LoadingBlock label="Loading the request pipeline" rows={2} />
        </CardContent>
      </Card>
    );
  }
  const stages = [
    { key: "requests", label: "Requests received", value: funnel.requests },
    { key: "quoted", label: "Quotation issued", value: funnel.quoted },
    { key: "paid", label: "Payment verified", value: funnel.paid },
    { key: "started", label: "Project started", value: funnel.started },
  ];
  const items: BarDatum[] = stages.map((stage, index) => ({
    key: stage.key,
    label: stage.label,
    value: stage.value,
    color: FUNNEL_COLORS[index],
    details:
      index === 0
        ? [{ label: "requests created in this period", value: formatNumber(stage.value) }]
        : [
            { label: "of the previous stage", value: share(stage.value, stages[index - 1].value) },
            { label: "of all requests", value: share(stage.value, stages[0].value) },
          ],
  }));
  return (
    <ChartFrame
      title="Request pipeline"
      description="Requests created in this period and how far each one has progressed. Each stage is part of the one above it."
      loading={refreshing}
      empty={funnel.requests === 0}
      emptyTitle="No requests to follow yet"
      table={
        <ChartTable
          caption="Request pipeline stages"
          rows={stages}
          rowKey={(row) => row.key}
          columns={[
            { key: "stage", label: "Stage", render: (row) => row.label },
            { key: "count", label: "Requests", numeric: true, render: (row) => formatNumber(row.value) },
            {
              key: "previous",
              label: "Of previous stage",
              numeric: true,
              render: (row) => {
                const index = stages.indexOf(row);
                return index === 0 ? "—" : share(row.value, stages[index - 1].value);
              },
            },
            { key: "all", label: "Of all requests", numeric: true, render: (row) => share(row.value, stages[0].value) },
          ]}
        />
      }
    >
      <RankedBars items={items} formatValue={formatNumber} ariaLabel="Request pipeline stages" />
    </ChartFrame>
  );
}

function ServicesChart({ data, refreshing }: { data: BusinessMetrics; refreshing: boolean }) {
  const services = data.requests.by_service;
  const items: BarDatum[] = services.map((service) => ({
    key: service.service,
    label: service.title,
    value: service.count,
    details: [
      { label: "won (approved)", value: formatNumber(service.won) },
      { label: "won rate", value: share(service.won, service.count) },
    ],
  }));
  return (
    <ChartFrame
      title="Requests by service"
      description="Which services customers ask for in this period, most requested first."
      loading={refreshing}
      empty={items.length === 0}
      emptyTitle="No service requests in this period"
      table={
        <ChartTable
          caption="Requests and approvals by service"
          rows={services}
          rowKey={(row) => row.service}
          columns={[
            { key: "service", label: "Service", render: (row) => row.title },
            { key: "count", label: "Requests", numeric: true, render: (row) => formatNumber(row.count) },
            { key: "won", label: "Won", numeric: true, render: (row) => formatNumber(row.won) },
            { key: "rate", label: "Won rate", numeric: true, render: (row) => share(row.won, row.count) },
          ]}
        />
      }
    >
      <RankedBars items={items} formatValue={formatNumber} ariaLabel="Requests by service" />
    </ChartFrame>
  );
}

function SnapshotRow({ label, value, note, attention }: { label: string; value: string; note?: string; attention?: boolean }) {
  return (
    <li className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink">{label}</p>
        {note ? <p className="mt-0.5 text-xs text-mut">{note}</p> : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {attention !== undefined ? (
          attention ? (
            <Badge tone="warning">
              <IconAlert size={12} />
              Needs attention
            </Badge>
          ) : (
            <Badge tone="success">
              <IconCheck size={12} />
              Clear
            </Badge>
          )
        ) : null}
        <span className="text-base font-semibold text-ink">{value}</span>
      </div>
    </li>
  );
}

function RightNow({ data }: { data: BusinessMetrics }) {
  const openProjects = data.projects.planning + data.projects.active + data.projects.on_hold;
  return (
    <Card className="h-fit">
      <CardHeader>
        <div>
          <CardTitle>Right now</CardTitle>
          <p className="mt-1 text-sm text-mut">Current position, not limited to the date range.</p>
        </div>
      </CardHeader>
      <CardContent className="pt-1">
        <ul className="divide-y divide-line">
          <SnapshotRow
            label="Milestones awaiting payment"
            value={formatKES(data.outstanding.due_kes)}
            note={`${formatNumber(data.outstanding.due_count)} milestone${data.outstanding.due_count === 1 ? "" : "s"} due, link issued, in progress or failed`}
          />
          <SnapshotRow
            label="Payments under review"
            value={formatNumber(data.outstanding.review_required)}
            note="Amount or currency did not match; check before releasing work"
            attention={data.outstanding.review_required > 0}
          />
          <SnapshotRow label="Scheduled milestones" value={formatKES(data.outstanding.locked_kes)} note="Not yet due (completion and handover)" />
          <SnapshotRow
            label="Open projects"
            value={formatNumber(openProjects)}
            note={`${formatNumber(data.projects.active)} active · ${formatNumber(data.projects.on_hold)} on hold · ${formatNumber(data.projects.overdue_tasks)} overdue tasks`}
            attention={data.projects.overdue_tasks > 0}
          />
          <SnapshotRow
            label="Movie Shop deliveries waiting"
            value={formatNumber(data.movie.awaiting_delivery)}
            note={`${formatNumber(data.movie.overdue_deliveries)} past the 24-hour delivery window (live orders only)`}
            attention={data.movie.overdue_deliveries > 0}
          />
        </ul>
      </CardContent>
    </Card>
  );
}

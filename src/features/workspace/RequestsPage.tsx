import { useMemo, useState } from "react";
import { Link } from "@/app/router";
import {
  ButtonLink,
  Card,
  CardContent,
  EmptyState,
  ErrorState,
  IconList,
  LoadingBlock,
  PageHeader,
  Segmented,
  StatusBadge,
} from "@/components/ui";
import { loadMyServiceRequests, type ServiceRequest } from "@/lib/api";
import {
  formatDate,
  formatPrice,
  label,
  projectStatusLabels,
  quotationStatusLabels,
  requestStatusLabels,
  timelineLabels,
} from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { LimitedDataNotice, RefreshButton } from "./components";

type Filter = "all" | "open" | "approved" | "closed";

const FILTERS: ReadonlyArray<{ value: Filter; label: string }> = [
  { value: "all", label: "All" },
  { value: "open", label: "In review" },
  { value: "approved", label: "Approved" },
  { value: "closed", label: "Closed" },
];

const STEPS = ["new", "contacted", "quoted", "won"] as const;

function matches(request: ServiceRequest, filter: Filter): boolean {
  if (filter === "open") return ["new", "contacted", "quoted"].includes(request.status);
  if (filter === "approved") return request.status === "won";
  if (filter === "closed") return request.status === "lost";
  return true;
}

export default function RequestsPage() {
  const { data, error, loading, reload } = useAsync(loadMyServiceRequests, []);
  const [filter, setFilter] = useState<Filter>("all");
  const requests = useMemo(() => (data?.requests ?? []).filter((request) => matches(request, filter)), [data, filter]);

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Orders and payments"
        title="Service requests"
        description="Each service in an order becomes a request that Venus reviews before sending an approved quotation."
        actions={<RefreshButton onClick={reload} loading={loading && Boolean(data)} />}
      />

      {data?.limited ? (
        <LimitedDataNotice>
          These are the requests you sent while signed in. Package details, quotations and project links will be added here once
          the workspace update is switched on.
        </LimitedDataNotice>
      ) : null}

      {loading && !data ? (
        <LoadingBlock label="Loading your service requests" />
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : (data?.requests.length ?? 0) === 0 ? (
        <EmptyState icon={<IconList size={22} />} title="No service requests yet" action={<ButtonLink to="/services">Browse services</ButtonLink>}>
          Choose a service and package, describe what you need and submit your order. It will appear here straight away.
        </EmptyState>
      ) : (
        <>
          <Segmented label="Filter requests" value={filter} options={FILTERS} onChange={setFilter} />
          {requests.length === 0 ? (
            <p className="text-sm text-mut">No requests match this filter.</p>
          ) : (
            <ul className="grid gap-4">
              {requests.map((request) => (
                <li key={request.id}>
                  <RequestCard request={request} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <p className="text-sm leading-relaxed text-mut">
        Package prices shown with a request are indicative. Venus confirms the final price in an approved quotation, and nothing is
        charged before you choose to pay its deposit.
      </p>
    </div>
  );
}

function RequestCard({ request }: { request: ServiceRequest }) {
  const closed = request.status === "lost";
  const stepIndex = STEPS.indexOf(request.status as (typeof STEPS)[number]);
  return (
    <Card>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight text-ink">
              {request.service_title}
              {request.package_name ? <span className="font-normal text-mut"> · {request.package_name}</span> : null}
            </h2>
            <p className="mt-1 text-sm text-mut">
              Sent {formatDate(request.created_at)}
              {request.order_number ? ` · Order ${request.order_number}` : ""}
              {request.timeline ? ` · ${label(timelineLabels, request.timeline)}` : ""}
            </p>
          </div>
          <StatusBadge status={request.status} label={label(requestStatusLabels, request.status)} />
        </div>

        {closed ? null : (
          <ol className="grid grid-cols-4 gap-1.5" aria-label="Review progress">
            {STEPS.map((step, index) => {
              const done = stepIndex >= index;
              return (
                <li key={step} className="grid gap-1.5">
                  <span className={done ? "h-1.5 rounded-full bg-acc" : "h-1.5 rounded-full bg-card"} aria-hidden="true" />
                  <span className={done ? "text-[11px] font-semibold text-ink" : "text-[11px] text-mut"}>
                    {label(requestStatusLabels, step)}
                    <span className="sr-only">{done ? " (reached)" : " (not reached yet)"}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}

        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {request.package_price_kes !== null ? (
            <div className="flex justify-between gap-3 sm:block">
              <dt className="text-mut">Indicative package price</dt>
              <dd className="font-medium text-ink">{formatPrice(request.package_price_kes, request.billing_period)}</dd>
            </div>
          ) : null}
          {request.quotation ? (
            <div className="flex justify-between gap-3 sm:block">
              <dt className="text-mut">Approved quotation</dt>
              <dd className="font-medium text-ink">
                <Link to={`/workspace/quotations#quote-${request.quotation.id}`} className="text-link underline-offset-4 hover:underline">
                  {formatPrice(request.quotation.total_kes)} · {label(quotationStatusLabels, request.quotation.status)}
                </Link>
              </dd>
            </div>
          ) : null}
          {request.project ? (
            <div className="flex justify-between gap-3 sm:block">
              <dt className="text-mut">Project</dt>
              <dd className="font-medium text-ink">
                <Link to={`/workspace/projects#project-${request.project.id}`} className="text-link underline-offset-4 hover:underline">
                  {request.project.name} · {label(projectStatusLabels, request.project.status)}
                </Link>
              </dd>
            </div>
          ) : null}
        </dl>

        <details className="group rounded-xl bg-card px-4 py-3 text-sm">
          <summary className="cursor-pointer font-semibold text-ink">Your requirements</summary>
          <p className="mt-2 whitespace-pre-line break-words leading-relaxed text-mut">{request.details}</p>
        </details>
      </CardContent>
    </Card>
  );
}

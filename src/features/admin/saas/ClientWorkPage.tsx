import { useMemo, useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  DetailRow,
  Dialog,
  EmptyState,
  ErrorState,
  IconBriefcase,
  IconExternal,
  IconRefresh,
  IconSearch,
  Input,
  LoadingBlock,
  PageHeader,
  Segmented,
  Select,
  StatusBadge,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  useToast,
} from "@/components/ui";
import { legacyConsoleUrl, listServiceRequests, updateServiceRequestStatus, type AdminServiceRequest, type RequestStatus } from "@/lib/admin-api";
import { useAuth } from "@/lib/auth";
import { formatDateTime, formatKES, formatPrice, label, quotationStatusLabels, relativeTime, timelineLabels } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { RequirePermission } from "../shared/access";
import { REQUEST_STATUS_ORDER, requestStatusAdminLabels } from "../shared/labels";
import { useServiceTitles } from "../shared/people";

type Filter = RequestStatus | "all";

const FILTERS: ReadonlyArray<{ value: Filter; label: string }> = [
  { value: "all", label: "All" },
  ...REQUEST_STATUS_ORDER.map((status) => ({ value: status, label: requestStatusAdminLabels[status] })),
];

const STATUS_HELP: Record<RequestStatus, string> = {
  new: "Received and not yet answered.",
  contacted: "Venus has replied and is clarifying the brief.",
  quoted: "A quotation has been prepared for the customer.",
  won: "The customer approved the work. A project can now be started in Project management.",
  lost: "Closed without going ahead.",
};

export default function ClientWorkPage() {
  return (
    <RequirePermission anyOf={["operations.manage"]}>
      <ClientWork />
    </RequirePermission>
  );
}

function ClientWork() {
  const { access } = useAuth();
  const [filter, setFilter] = useState<Filter>("new");
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const requests = useAsync(() => listServiceRequests({ status: filter, search }), [filter, search]);
  const serviceTitle = useServiceTitles();
  const rows = requests.data ?? [];
  const open = useMemo(() => rows.find((row) => row.id === openId) ?? null, [rows, openId]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSearch(draft.trim().slice(0, 80));
  };

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="SaaS workspace"
        title="Client work"
        description="Service requests from the quote form and storefront orders. Move each one through the pipeline; customers with a Venus account get a notification for each status change."
        actions={
          <>
            <Button variant="secondary" size="sm" loading={requests.loading} onClick={requests.reload}>
              <IconRefresh size={16} />
              Refresh
            </Button>
            {access.isOwner ? (
              <a href={legacyConsoleUrl("quotes")} className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-link hover:bg-card">
                Build quotations
                <IconExternal size={15} />
              </a>
            ) : null}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Filter by status" value={filter} options={FILTERS} onChange={setFilter} />
        <form onSubmit={submit} role="search" className="flex w-full max-w-sm gap-2">
          <label htmlFor="request-search" className="sr-only">
            Search by name, email or company
          </label>
          <Input id="request-search" type="search" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Name, email or company" maxLength={80} />
          <Button type="submit" variant="secondary">
            <IconSearch size={16} />
            Search
          </Button>
        </form>
      </div>

      {requests.error ? (
        <ErrorState error={requests.error} onRetry={requests.reload} />
      ) : !requests.data ? (
        <LoadingBlock label="Loading service requests" rows={4} />
      ) : rows.length === 0 ? (
        <EmptyState icon={<IconBriefcase size={22} />} title={search ? "No requests match this search" : filter === "new" ? "No new requests" : "No requests here"}>
          {filter === "new" && !search ? "Every request has had a first response." : "Try another status or search."}
        </EmptyState>
      ) : (
        <Table caption="Service requests">
          <THead>
            <TR>
              <TH>Received</TH>
              <TH>Customer</TH>
              <TH>Service</TH>
              <TH>Status</TH>
              <TH>
                <span className="sr-only">Open</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((request) => (
              <TR key={request.id}>
                <TD className="whitespace-nowrap text-mut" title={formatDateTime(request.created_at)}>
                  {relativeTime(request.created_at)}
                </TD>
                <TD>
                  <p className="font-medium text-ink">{request.name}</p>
                  <p className="break-all text-xs text-mut">{request.company ? `${request.company} · ` : ""}{request.email}</p>
                </TD>
                <TD>
                  <p className="text-ink">{serviceTitle(request.service)}</p>
                  <p className="text-xs text-mut">
                    {request.package_name ? `${request.package_name} · ${formatPrice(request.package_price_kes, request.billing_period)}` : "Custom request"}
                    {request.order_number ? ` · Order ${request.order_number}` : ""}
                  </p>
                </TD>
                <TD>
                  <div className="flex flex-wrap gap-1.5">
                    <StatusBadge status={request.status} label={requestStatusAdminLabels[request.status]} />
                    {request.quotation ? <Badge tone="neutral">Quotation {label(quotationStatusLabels, request.quotation.status).toLowerCase()}</Badge> : null}
                  </div>
                </TD>
                <TD className="text-right">
                  <Button variant="secondary" size="sm" onClick={() => setOpenId(request.id)}>
                    Open
                  </Button>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {rows.length >= 200 ? <p className="text-xs text-mut">Showing the 200 newest matches. Search to narrow the list.</p> : null}

      {open ? <RequestDialog request={open} serviceTitle={serviceTitle(open.service)} onClose={() => setOpenId(null)} onChanged={requests.reload} /> : null}
    </div>
  );
}

function RequestDialog({ request, serviceTitle, onClose, onChanged }: { request: AdminServiceRequest; serviceTitle: string; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [status, setStatus] = useState<RequestStatus>(request.status);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = status !== request.status;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await updateServiceRequestStatus(request.id, status);
      toast(`Request marked ${requestStatusAdminLabels[status].toLowerCase()}.`, "success");
      onChanged();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The status could not be changed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={request.name}
      description={`${serviceTitle} · received ${formatDateTime(request.created_at)}`}
      className="w-[min(680px,calc(100%-32px))]"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button loading={saving} disabled={!changed} onClick={save}>
            Save status
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <dl className="divide-y divide-line">
          <DetailRow label="Email">
            <a href={`mailto:${request.email}`} className="break-all text-link underline-offset-4 hover:underline">
              {request.email}
            </a>
          </DetailRow>
          {request.phone ? (
            <DetailRow label="Phone">
              <a href={`tel:${request.phone.replace(/\s/g, "")}`} className="text-link underline-offset-4 hover:underline">
                {request.phone}
              </a>
            </DetailRow>
          ) : null}
          {request.company ? <DetailRow label="Company">{request.company}</DetailRow> : null}
          {request.order_number ? <DetailRow label="Storefront order">{request.order_number}</DetailRow> : null}
          <DetailRow label="Package">{request.package_name ? `${request.package_name} (indicative ${formatPrice(request.package_price_kes, request.billing_period)})` : "Custom request"}</DetailRow>
          {request.timeline ? <DetailRow label="Timeline">{label(timelineLabels, request.timeline)}</DetailRow> : null}
          {request.budget_range ? <DetailRow label="Budget">{request.budget_range}</DetailRow> : null}
          {request.quotation ? (
            <DetailRow label="Quotation">
              {formatKES(request.quotation.total_kes)} · {label(quotationStatusLabels, request.quotation.status)}
            </DetailRow>
          ) : null}
        </dl>
        <div>
          <p className="text-sm font-semibold text-ink">Requirements</p>
          <p className="mt-1 whitespace-pre-wrap break-words rounded-xl bg-card px-4 py-3 text-sm leading-relaxed text-ink">{request.details}</p>
        </div>
        <div className="grid gap-2">
          <label htmlFor="request-status" className="text-sm font-semibold text-ink">
            Status
          </label>
          <Select id="request-status" value={status} onChange={(event) => setStatus(event.target.value as RequestStatus)}>
            {REQUEST_STATUS_ORDER.map((value) => (
              <option key={value} value={value}>
                {requestStatusAdminLabels[value]}
              </option>
            ))}
          </Select>
          <p className="text-sm text-mut">{STATUS_HELP[status]}</p>
          {changed && status === "lost" && request.quotation && request.quotation.status !== "cancelled" ? (
            <Alert tone="warning">This request has an active quotation. Closing the request does not cancel the quotation or any payment link.</Alert>
          ) : null}
        </div>
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </div>
    </Dialog>
  );
}

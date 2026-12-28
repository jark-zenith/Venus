import { useState } from "react";
import { DateRangeFilter, useDateRange } from "@/components/dashboard";
import {
  Alert,
  Badge,
  Button,
  DetailRow,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  IconCard,
  IconFilm,
  IconLayers,
  IconRefresh,
  Input,
  LoadingBlock,
  PageHeader,
  Segmented,
  StatusBadge,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  useToast,
} from "@/components/ui";
import {
  getReportRows,
  listCustomerOrders,
  listMovieOrders,
  listShopOrders,
  listOpenMilestones,
  listOrderItems,
  recordRefund,
  setMovieOrderFulfilment,
  setShopOrderFulfilment,
  type AdminCustomerOrder,
  type AdminMovieOrder,
  type AdminShopOrder,
  type PaymentReportRow,
} from "@/lib/admin-api";
import { useAuth } from "@/lib/auth";
import {
  formatDate,
  formatDateTime,
  formatKES,
  formatPrice,
  fulfilmentLabels,
  installmentStatusLabels,
  label,
  nairobiToday,
  paymentStatusLabels,
  relativeTime,
  stageLabels,
} from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { RequirePermission } from "../shared/access";
import { requestStatusAdminLabels, sourceLabels } from "../shared/labels";
import { useServiceTitles } from "../shared/people";

type Tab = "orders" | "milestones" | "payments" | "movie" | "shop";

export default function CommercePage({ initialTab = "orders" }: { initialTab?: Tab } = {}) {
  return (
    <RequirePermission anyOf={["finance.view", "operations.manage"]}>
      <Commerce initialTab={initialTab} />
    </RequirePermission>
  );
}

function Commerce({ initialTab }: { initialTab: Tab }) {
  const { can } = useAuth();
  const tabs: Array<{ value: Tab; label: string }> = [
    { value: "orders" as const, label: "Customer orders" },
    ...(can("finance.view") ? [{ value: "milestones" as const, label: "Open milestones" }, { value: "payments" as const, label: "Payments and refunds" }] : []),
    { value: "movie" as const, label: "Movie Shop orders" },
    { value: "shop" as const, label: "Electronics Shop orders" },
  ];
  const [tab, setTab] = useState<Tab>(initialTab);

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="SaaS workspace"
        title="Commerce operations"
        description="Orders, quotation milestones, M-Pesa-confirmed payments and fulfilment. Payment states are set by server-verified Safaricom callbacks."
      />
      <Segmented label="Commerce area" value={tab} options={tabs} onChange={setTab} />
      {tab === "orders" ? <OrdersTab /> : null}
      {tab === "milestones" ? <MilestonesTab /> : null}
      {tab === "payments" ? <PaymentsTab /> : null}
      {tab === "movie" ? <MovieTab /> : null}
      {tab === "shop" ? <ShopTab /> : null}
    </div>
  );
}

function RefreshAction({ loading, onClick }: { loading: boolean; onClick: () => void }) {
  return (
    <Button variant="secondary" size="sm" loading={loading} onClick={onClick}>
      <IconRefresh size={16} />
      Refresh
    </Button>
  );
}

// ---------------------------------------------------------------------------
// Customer orders
// ---------------------------------------------------------------------------

function OrdersTab() {
  const orders = useAsync(() => listCustomerOrders(100), []);
  const [open, setOpen] = useState<AdminCustomerOrder | null>(null);
  const rows = orders.data ?? [];

  return (
    <section aria-label="Customer orders" className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-mut">
          Each storefront order creates one service request per item. Totals are indicative package prices; customers pay only after an approved quotation.
        </p>
        <RefreshAction loading={orders.loading} onClick={orders.reload} />
      </div>
      {orders.error ? (
        <ErrorState error={orders.error} onRetry={orders.reload} />
      ) : !orders.data ? (
        <LoadingBlock label="Loading orders" />
      ) : rows.length === 0 ? (
        <EmptyState icon={<IconLayers size={22} />} title="No storefront orders yet">
          Orders appear here when signed-in customers check out from the service catalogue.
        </EmptyState>
      ) : (
        <Table caption="Customer orders, newest first">
          <THead>
            <TR>
              <TH>Order</TH>
              <TH>Customer</TH>
              <TH className="text-right">Items</TH>
              <TH className="text-right">Indicative total</TH>
              <TH>Status</TH>
              <TH>
                <span className="sr-only">Open</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((order) => (
              <TR key={order.id}>
                <TD>
                  <p className="font-mono text-sm font-semibold text-ink">{order.order_number}</p>
                  <p className="text-xs text-mut">{formatDateTime(order.created_at)}</p>
                </TD>
                <TD>
                  <p className="font-medium text-ink">{order.contact_name}</p>
                  <p className="break-all text-xs text-mut">{order.company ? `${order.company} · ` : ""}{order.contact_email}</p>
                </TD>
                <TD numeric>{order.item_count}</TD>
                <TD numeric>{formatKES(order.indicative_total_kes)}</TD>
                <TD>
                  <StatusBadge status={order.status} label={order.status === "cancelled" ? "Cancelled" : "Submitted"} />
                </TD>
                <TD className="text-right">
                  <Button variant="secondary" size="sm" onClick={() => setOpen(order)}>
                    Items
                  </Button>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {open ? <OrderDialog order={open} onClose={() => setOpen(null)} /> : null}
    </section>
  );
}

function OrderDialog({ order, onClose }: { order: AdminCustomerOrder; onClose: () => void }) {
  const items = useAsync(() => listOrderItems(order.id), [order.id]);
  const serviceTitle = useServiceTitles();
  return (
    <Dialog open onClose={onClose} title={`Order ${order.order_number}`} description={`${order.contact_name} · ${formatDateTime(order.created_at)}`} className="w-[min(680px,calc(100%-32px))]">
      <div className="grid gap-4">
        <dl className="divide-y divide-line">
          <DetailRow label="Email">{order.contact_email}</DetailRow>
          {order.contact_phone ? <DetailRow label="Phone">{order.contact_phone}</DetailRow> : null}
          {order.company ? <DetailRow label="Company">{order.company}</DetailRow> : null}
          <DetailRow label="Indicative total">{formatKES(order.indicative_total_kes)}</DetailRow>
          {order.cancelled_at ? <DetailRow label="Cancelled">{formatDateTime(order.cancelled_at)}</DetailRow> : null}
        </dl>
        {order.notes ? <p className="whitespace-pre-wrap rounded-xl bg-card px-4 py-3 text-sm text-ink">{order.notes}</p> : null}
        {items.error ? (
          <ErrorState error={items.error} onRetry={items.reload} />
        ) : !items.data ? (
          <LoadingBlock label="Loading order items" rows={2} />
        ) : items.data.length === 0 ? (
          <p className="text-sm text-mut">You do not have access to this order's service requests.</p>
        ) : (
          <ul className="grid gap-2">
            {items.data.map((item) => (
              <li key={item.id} className="rounded-xl border border-line px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-ink">{serviceTitle(item.service)}</p>
                  <StatusBadge status={item.status} label={requestStatusAdminLabels[item.status]} />
                </div>
                <p className="text-sm text-mut">{item.package_name ? `${item.package_name} · ${formatPrice(item.package_price_kes, item.billing_period)}` : "Custom request"}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Open quotation milestones (finance)
// ---------------------------------------------------------------------------

function MilestonesTab() {
  const milestones = useAsync(listOpenMilestones, []);
  const serviceTitle = useServiceTitles();
  const rows = milestones.data ?? [];
  const review = rows.filter((row) => row.status === "review_required").length;

  return (
    <section aria-label="Open milestones" className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-mut">Quotation milestones (40% deposit, 40% completion, 20% handover) that are due, in progress, failed or under review.</p>
        <RefreshAction loading={milestones.loading} onClick={milestones.reload} />
      </div>
      {review > 0 ? (
        <Alert tone="warning" title={`${review} payment${review === 1 ? "" : "s"} under review`}>
          Paystack reported an amount or currency that did not match the milestone. Confirm the payment in the Paystack dashboard before releasing work, then resolve it in the operations console.
        </Alert>
      ) : null}
      {milestones.error ? (
        <ErrorState error={milestones.error} onRetry={milestones.reload} />
      ) : !milestones.data ? (
        <LoadingBlock label="Loading milestones" />
      ) : rows.length === 0 ? (
        <EmptyState icon={<IconCard size={22} />} title="No milestones need attention">
          Every issued milestone is either paid or not yet due.
        </EmptyState>
      ) : (
        <Table caption="Open quotation milestones">
          <THead>
            <TR>
              <TH>Customer</TH>
              <TH>Milestone</TH>
              <TH className="text-right">Amount</TH>
              <TH>Status</TH>
              <TH>Updated</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((row) => (
              <TR key={row.id}>
                <TD>
                  <p className="font-medium text-ink">{row.quote?.request?.company || row.quote?.request?.name || "—"}</p>
                  <p className="break-all text-xs text-mut">{row.quote?.request?.email ?? ""}</p>
                </TD>
                <TD>
                  <p className="text-ink">{label(stageLabels, row.stage)}</p>
                  <p className="text-xs text-mut">
                    {row.quote?.request ? serviceTitle(row.quote.request.service) : ""}
                    {row.quote ? ` · quotation ${formatKES(row.quote.total_kes)}` : ""}
                  </p>
                </TD>
                <TD numeric>{formatKES(row.amount_kes)}</TD>
                <TD>
                  <StatusBadge status={row.status} label={label(installmentStatusLabels, row.status)} />
                  {row.status === "link_issued" && row.token_expires_at ? (
                    <p className="mt-1 text-xs text-mut">
                      Link {new Date(row.token_expires_at).getTime() < Date.now() ? "expired" : "expires"} {relativeTime(row.token_expires_at)}
                    </p>
                  ) : null}
                </TD>
                <TD className="whitespace-nowrap text-mut">{relativeTime(row.updated_at)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Verified payments and refunds (finance)
// ---------------------------------------------------------------------------

function PaymentsTab() {
  const { can } = useAuth();
  const [range, setRange] = useDateRange();
  const payments = useAsync(
    async () => (await getReportRows("payments", range.from, range.to)) as unknown as PaymentReportRow[],
    [range.from.getTime(), range.to.getTime()],
  );
  const [refunding, setRefunding] = useState<PaymentReportRow | null>(null);
  const rows = (payments.data ?? []).filter((row) => row.status === "paid" || row.refunded_kes > 0).slice().reverse();
  const canRefund = can("finance.manage");

  return (
    <section aria-label="Payments and refunds" className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-mut">
          Verified payments started in the selected period. Refunds are processed in the Paystack dashboard first, then recorded here so receipts, reports and the customer's account stay accurate.
        </p>
        <RefreshAction loading={payments.loading} onClick={payments.reload} />
      </div>
      <DateRangeFilter range={range} onChange={setRange} />
      {!canRefund ? <Alert tone="info">Recording refunds needs the "Finance (manage)" permission.</Alert> : null}
      {payments.error ? (
        <ErrorState error={payments.error} onRetry={payments.reload} />
      ) : !payments.data ? (
        <LoadingBlock label="Loading payments" />
      ) : rows.length === 0 ? (
        <EmptyState icon={<IconCard size={22} />} title="No verified payments in this period">
          Choose a longer range, or see every attempt in Business analytics → Reports.
        </EmptyState>
      ) : (
        <Table caption="Verified payments">
          <THead>
            <TR>
              <TH>Paid</TH>
              <TH>Description</TH>
              <TH className="text-right">Amount</TH>
              <TH>Status</TH>
              <TH>
                <span className="sr-only">Refund</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((row) => {
              const refundable = row.amount_kes - row.refunded_kes;
              return (
                <TR key={`${row.source}-${row.reference}`}>
                  <TD className="whitespace-nowrap text-mut">{formatDate(row.paid_at ?? row.created_at)}</TD>
                  <TD>
                    <p className="text-ink">{row.description}</p>
                    <p className="break-all text-xs text-mut">
                      {label(sourceLabels, row.source)} · {row.customer_email ?? "—"}
                    </p>
                    <p className="break-all font-mono text-xs text-mut">{row.reference}</p>
                  </TD>
                  <TD numeric>
                    <span className="font-semibold">{formatKES(row.amount_kes)}</span>
                    {row.refunded_kes > 0 ? <span className="block text-xs text-mut">Refunded {formatKES(row.refunded_kes)}</span> : null}
                  </TD>
                  <TD>
                    <StatusBadge status={row.status} label={label(paymentStatusLabels, row.status)} />
                  </TD>
                  <TD className="text-right">
                    {canRefund && row.status === "paid" && row.reference && refundable > 0 ? (
                      <Button variant="secondary" size="sm" onClick={() => setRefunding(row)}>
                        Record refund
                      </Button>
                    ) : null}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      {refunding ? <RefundDialog payment={refunding} onClose={() => setRefunding(null)} onDone={payments.reload} /> : null}
    </section>
  );
}

function RefundDialog({ payment, onClose, onDone }: { payment: PaymentReportRow; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const maximum = payment.amount_kes - payment.refunded_kes;
  const [amount, setAmount] = useState(String(maximum));
  const [reason, setReason] = useState("");
  const [providerReference, setProviderReference] = useState("");
  const [refundedOn, setRefundedOn] = useState(nairobiToday());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const next: Record<string, string> = {};
    const value = Number(amount);
    if (!Number.isInteger(value) || value < 1 || value > maximum) next.amount = `Enter whole shillings from 1 to ${formatKES(maximum)}.`;
    if (reason.trim().length < 5 || reason.trim().length > 500) next.reason = "Give a reason of 5 to 500 characters.";
    if (providerReference.trim().length > 120) next.providerReference = "The reference is too long.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(refundedOn) || refundedOn > nairobiToday()) next.refundedOn = "Choose today or an earlier date.";
    setErrors(next);
    setFailure(null);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      await recordRefund({
        reference: payment.reference ?? "",
        amountKes: value,
        reason,
        providerReference,
        refundedAt: refundedOn === nairobiToday() ? null : `${refundedOn}T12:00:00+03:00`,
      });
      toast("Refund recorded.", "success");
      onDone();
      onClose();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "The refund could not be recorded.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Record a refund"
      description={`${payment.description} · paid ${formatKES(payment.amount_kes)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={saving} onClick={submit}>
            Record refund
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Alert tone="warning">Record a refund only after it has been processed through the M-Pesa/Safaricom channel. This does not move money.</Alert>
        <Field label="Amount refunded (KES)" hint={`Up to ${formatKES(maximum)} remains refundable.`} error={errors.amount}>
          {({ id, describedBy, invalid }) => (
            <Input id={id} inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value.replace(/[^0-9]/g, ""))} aria-describedby={describedBy} aria-invalid={invalid} />
          )}
        </Field>
        <Field label="Reason" hint="Shown in finance reports and the audit log." error={errors.reason}>
          {({ id, describedBy, invalid }) => <Input id={id} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="M-Pesa refund receipt/reference" optional error={errors.providerReference}>
            {({ id, describedBy, invalid }) => (
              <Input id={id} value={providerReference} maxLength={120} onChange={(event) => setProviderReference(event.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />
            )}
          </Field>
          <Field label="Refunded on" error={errors.refundedOn}>
            {({ id, describedBy, invalid }) => (
              <Input id={id} type="date" max={nairobiToday()} value={refundedOn} onChange={(event) => setRefundedOn(event.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />
            )}
          </Field>
        </div>
        {failure ? <Alert tone="danger">{failure}</Alert> : null}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Movie Shop orders (purchases stay disabled; fulfilment is owner-only)
// ---------------------------------------------------------------------------

function fulfilmentAction(order: AdminMovieOrder): "awaiting_delivery" | "sent" | null {
  if (order.status !== "paid" || order.test_mode) return null;
  if (!order.product?.rights_confirmed || order.product.is_test_only) return null;
  if (order.fulfillment_status === "blocked_pending_rights") return "awaiting_delivery";
  if (order.fulfillment_status === "awaiting_delivery") return "sent";
  return null;
}

function ShopTab() {
  const toast = useToast();
  const orders = useAsync(() => listShopOrders(100), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rows = orders.data ?? [];

  const advance = async (order: AdminShopOrder, status: "awaiting_delivery" | "sent") => {
    setBusy(order.id); setError(null);
    try {
      await setShopOrderFulfilment(order.id, status);
      toast(status === "sent" ? "Electronics order marked as delivered." : "Stock confirmed; order moved to awaiting delivery.", "success");
      orders.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The fulfilment status could not be changed.");
    } finally { setBusy(null); }
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-lg font-semibold text-ink">Electronics Shop orders</h2>
          <p className="mt-1 text-sm text-mut">M-Pesa callbacks confirm product payments. Confirm stock before arranging delivery; delivery is charged separately.</p></div>
        <RefreshAction loading={orders.loading} onClick={orders.reload} />
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {orders.error ? <ErrorState error={orders.error} onRetry={orders.reload} /> : null}
      {!orders.loading && !rows.length ? <EmptyState title="No electronics orders yet">Paid Electronics Shop orders will appear here after M-Pesa confirms them.</EmptyState> : null}
      {rows.length ? <Table>
        <THead><TR><TH>Order</TH><TH>Customer</TH><TH>Amount</TH><TH>Payment</TH><TH>Fulfilment</TH><TH>Action</TH></TR></THead>
        <TBody>{rows.map((order) => {
          const next = order.status === "paid" && order.fulfillment_status === "pending_stock_confirmation" ? "awaiting_delivery"
            : order.status === "paid" && order.fulfillment_status === "awaiting_delivery" ? "sent" : null;
          return <TR key={order.id}>
            <TD><div className="font-medium text-ink">{order.product_title}</div><div className="text-xs text-mut">{order.quantity} × {formatKES(order.unit_price_kes)}</div>
              <div className="text-xs text-mut">{formatDateTime(order.created_at)}</div><div className="text-xs text-mut">Ref: {order.payment_reference}</div></TD>
            <TD><div className="font-medium text-ink">{order.customer_name}</div><a className="text-xs text-link" href={"mailto:" + encodeURIComponent(order.customer_email)}>{order.customer_email}</a>
              <div className="text-xs text-mut"><a href={"tel:" + encodeURIComponent(order.customer_phone)}>{order.customer_phone}</a></div>
              {order.delivery_location ? <div className="text-xs text-mut">{order.delivery_location}</div> : null}</TD>
            <TD><div className="font-semibold text-ink">{formatKES(order.amount_kes)}</div><div className="text-xs text-mut">Delivery separate</div></TD>
            <TD><StatusBadge status={order.status} label={label(paymentStatusLabels, order.status)} /></TD>
            <TD><StatusBadge status={order.fulfillment_status} label={label(fulfilmentLabels, order.fulfillment_status)} /></TD>
            <TD>{next ? <Button size="sm" variant="secondary" disabled={busy === order.id} loading={busy === order.id} onClick={() => void advance(order, next)}>
              {next === "awaiting_delivery" ? "Confirm stock" : "Mark delivered"}
            </Button> : <span className="text-xs text-mut">{order.delivered_at ? "Delivered " + formatDateTime(order.delivered_at) : "No action"}</span>}</TD>
          </TR>;
        })}</TBody>
      </Table> : null}
    </div>
  );
}

function MovieTab() {
  const { access } = useAuth();
  const toast = useToast();
  const orders = useAsync(() => listMovieOrders(100), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rows = orders.data ?? [];

  const advance = async (order: AdminMovieOrder, status: "awaiting_delivery" | "sent") => {
    setBusy(order.id);
    setError(null);
    try {
      await setMovieOrderFulfilment(order.id, status);
      toast(status === "sent" ? "Order marked as delivered." : "Order moved to awaiting delivery.", "success");
      orders.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The fulfilment status could not be changed.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-label="Movie Shop orders" className="grid gap-4">
      <Alert tone="info" title="Movie Shop is open for M-Pesa purchases">
        Published titles with confirmed distribution rights can be bought at the listed price. Successful M-Pesa callbacks appear here; compose the delivery email and mark the order sent only after the authorized movie or delivery link has actually been sent. The delivery target is 24 hours from order creation.
      </Alert>
      <div className="flex justify-end">
        <RefreshAction loading={orders.loading} onClick={orders.reload} />
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {orders.error ? (
        <ErrorState error={orders.error} onRetry={orders.reload} />
      ) : !orders.data ? (
        <LoadingBlock label="Loading Movie Shop orders" />
      ) : rows.length === 0 ? (
        <EmptyState icon={<IconFilm size={22} />} title="No Movie Shop orders">
          Nothing has been ordered from the Movie Shop.
        </EmptyState>
      ) : (
        <Table caption="Movie Shop orders">
          <THead>
            <TR>
              <TH>Ordered</TH>
              <TH>Title</TH>
              <TH className="text-right">Amount</TH>
              <TH>Payment</TH>
              <TH>Fulfilment</TH>
              <TH>
                <span className="sr-only">Action</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((order) => {
              const action = access.isOwner ? fulfilmentAction(order) : null;
              const overdue = order.fulfillment_status === "awaiting_delivery" && order.delivery_due_at && new Date(order.delivery_due_at).getTime() < Date.now();
              return (
                <TR key={order.id}>
                  <TD className="whitespace-nowrap text-mut">{formatDateTime(order.created_at)}</TD>
                  <TD>
                    <p className="text-ink">{order.product_title}</p>
                    <p className="break-all text-xs text-mut">{order.customer_email}</p>
                    {order.customer_whatsapp ? <a className="text-xs text-link" href={`tel:${encodeURIComponent(order.customer_whatsapp)}`}>M-Pesa: {order.customer_whatsapp}</a> : null}
                    <a className="mt-1 inline-flex text-xs text-link" href={`mailto:${encodeURIComponent(order.customer_email)}?subject=${encodeURIComponent("Your Venus Movie Shop order: " + order.product_title)}&body=${encodeURIComponent("Hello,\n\nYour M-Pesa payment for " + order.product_title + " is confirmed.\n\n[Insert the authorized delivery link or attach the authorized movie here.]\n\nThank you,\nVenus")}`}>Compose delivery email</a>
                  </TD>
                  <TD numeric>{formatKES(order.amount_kes)}</TD>
                  <TD>
                    <div className="flex flex-wrap gap-1.5">
                      <StatusBadge status={order.status} label={label(paymentStatusLabels, order.status)} />
                      {order.test_mode ? <Badge>Test</Badge> : <Badge tone="accent">Live</Badge>}
                    </div>
                  </TD>
                  <TD>
                    <StatusBadge status={order.fulfillment_status} label={label(fulfilmentLabels, order.fulfillment_status)} />
                    {overdue ? <p className="mt-1 text-xs text-er">Past the 24-hour delivery window</p> : null}
                    {order.product && (!order.product.rights_confirmed || order.product.is_test_only) ? <p className="mt-1 text-xs text-mut">Rights not confirmed</p> : null}
                  </TD>
                  <TD className="text-right">
                    {action ? (
                      <Button variant="secondary" size="sm" loading={busy === order.id} onClick={() => void advance(order, action)}>
                        {action === "sent" ? "Mark delivered" : "Start delivery"}
                      </Button>
                    ) : null}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </section>
  );
}

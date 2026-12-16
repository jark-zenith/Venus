import { useMemo, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  EmptyState,
  ErrorState,
  IconFilm,
  IconLayers,
  LoadingBlock,
  PageHeader,
  StatusBadge,
  useToast,
} from "@/components/ui";
import {
  cancelMyOrder,
  getMyMovieOrders,
  getMyOrders,
  loadMyServiceRequests,
  type CustomerOrder,
  type MovieOrder,
  type ServiceRequest,
} from "@/lib/api";
import { toUserError } from "@/lib/errors";
import {
  formatDate,
  formatDateTime,
  formatKES,
  formatPrice,
  fulfilmentLabels,
  label,
  paymentStatusLabels,
  requestStatusLabels,
} from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { RefreshButton } from "./components";

const ORDER_STATUS_LABELS: Record<string, string> = { submitted: "Submitted", cancelled: "Cancelled" };

export default function OrdersPage() {
  const toast = useToast();
  const orders = useAsync(async () => {
    const [list, requests] = await Promise.all([getMyOrders(), loadMyServiceRequests()]);
    return { list, requests: requests.requests };
  }, []);
  const movies = useAsync(getMyMovieOrders, []);
  const [cancelling, setCancelling] = useState<CustomerOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const itemsByOrder = useMemo(() => {
    const map = new Map<string, ServiceRequest[]>();
    for (const request of orders.data?.requests ?? []) {
      if (!request.order_id) continue;
      map.set(request.order_id, [...(map.get(request.order_id) ?? []), request]);
    }
    return map;
  }, [orders.data]);

  const confirmCancel = async () => {
    if (!cancelling) return;
    setBusy(true);
    setCancelError(null);
    try {
      await cancelMyOrder(cancelling.id);
      toast(`Order ${cancelling.order_number} was cancelled.`, "success");
      setCancelling(null);
      orders.reload();
    } catch (failure) {
      setCancelError(toUserError(failure).message);
    } finally {
      setBusy(false);
    }
  };

  const refreshing = (orders.loading && Boolean(orders.data)) || (movies.loading && Boolean(movies.data));

  return (
    <div className="grid gap-8">
      <PageHeader
        eyebrow="Orders and payments"
        title="My orders"
        description="Service orders you submitted to Venus and any Movie Shop orders linked to your account."
        actions={
          <RefreshButton
            onClick={() => {
              orders.reload();
              movies.reload();
            }}
            loading={refreshing}
          />
        }
      />

      <section aria-labelledby="service-orders" className="grid gap-4">
        <h2 id="service-orders" className="text-lg font-semibold tracking-tight text-ink">
          Service orders
        </h2>
        {orders.loading && !orders.data ? (
          <LoadingBlock label="Loading your orders" rows={2} />
        ) : orders.error && !orders.data ? (
          <ErrorState error={orders.error} onRetry={orders.reload} />
        ) : (orders.data?.list.length ?? 0) === 0 ? (
          <EmptyState icon={<IconLayers size={22} />} title="No service orders yet" action={<ButtonLink to="/services">Browse services</ButtonLink>}>
            When you submit services from your request basket, the order and each service in it appear here.
          </EmptyState>
        ) : (
          <ul className="grid gap-4">
            {orders.data?.list.map((order) => {
              const items = itemsByOrder.get(order.id) ?? [];
              const cancellable = order.status === "submitted" && items.length > 0 && items.every((item) => item.status === "new");
              return (
                <li key={order.id}>
                  <OrderCard order={order} items={items} cancellable={cancellable} onCancel={() => setCancelling(order)} />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="movie-orders" className="grid gap-4">
        <h2 id="movie-orders" className="text-lg font-semibold tracking-tight text-ink">
          Movie Shop orders
        </h2>
        {movies.loading && !movies.data ? (
          <LoadingBlock label="Loading Movie Shop orders" rows={1} />
        ) : movies.error && !movies.data ? (
          <ErrorState error={movies.error} onRetry={movies.reload} />
        ) : (movies.data?.length ?? 0) === 0 ? (
          <EmptyState icon={<IconFilm size={22} />} title="No Movie Shop orders">
            Movie Shop orders placed with this account would appear here with their payment and email delivery status.
          </EmptyState>
        ) : (
          <ul className="grid gap-3">
            {movies.data?.map((order) => (
              <li key={order.id}>
                <MovieOrderRow order={order} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog
        open={Boolean(cancelling)}
        onClose={() => (busy ? undefined : setCancelling(null))}
        title="Cancel this order?"
        description={cancelling ? `Order ${cancelling.order_number}` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelling(null)} disabled={busy}>
              Keep order
            </Button>
            <Button variant="danger" onClick={confirmCancel} loading={busy}>
              Cancel order
            </Button>
          </>
        }
      >
        <div className="grid gap-3 text-sm leading-relaxed text-mut">
          <p>Venus has not started reviewing this order yet, so it can be cancelled. Nothing has been charged.</p>
          {cancelError ? <Alert tone="danger">{cancelError}</Alert> : null}
        </div>
      </Dialog>
    </div>
  );
}

function OrderCard({
  order,
  items,
  cancellable,
  onCancel,
}: {
  order: CustomerOrder;
  items: ServiceRequest[];
  cancellable: boolean;
  onCancel: () => void;
}) {
  return (
    <Card>
      <CardHeader>
        <div className="min-w-0">
          <CardTitle as="h3">Order {order.order_number}</CardTitle>
          <p className="mt-1 text-sm text-mut">
            Submitted {formatDateTime(order.created_at)} · {order.item_count} service{order.item_count === 1 ? "" : "s"}
          </p>
        </div>
        <StatusBadge status={order.status} label={label(ORDER_STATUS_LABELS, order.status)} />
      </CardHeader>
      <CardContent className="grid gap-4">
        {items.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-semibold text-ink">
                    {item.service_title}
                    {item.package_name ? <span className="font-normal text-mut"> · {item.package_name}</span> : null}
                  </p>
                  {item.package_price_kes !== null ? (
                    <p className="text-mut">Indicative {formatPrice(item.package_price_kes, item.billing_period)}</p>
                  ) : null}
                </div>
                <StatusBadge status={item.status} label={label(requestStatusLabels, item.status)} />
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="text-mut">
            Indicative total <span className="font-semibold text-ink">{formatKES(order.indicative_total_kes)}</span>
            <span className="block text-xs">Final prices are confirmed in approved quotations.</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <ButtonLink to="/workspace/requests" size="sm" variant="secondary">
              Track requests
            </ButtonLink>
            {cancellable ? (
              <Button size="sm" variant="ghost" onClick={onCancel}>
                Cancel order
              </Button>
            ) : null}
          </div>
        </div>
        {order.status === "cancelled" && order.cancelled_at ? (
          <p className="text-xs text-mut">Cancelled {formatDateTime(order.cancelled_at)}. Nothing was charged.</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function MovieOrderRow({ order }: { order: MovieOrder }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-4 text-sm">
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink">
          {order.product_title}
          <span className="font-normal text-mut"> · {order.product_type === "season" ? "Season" : "Movie"}</span>
        </p>
        <p className="text-mut">
          {formatKES(order.amount_kes)} · ordered {formatDate(order.created_at)}
          {order.paid_at ? ` · paid ${formatDate(order.paid_at)}` : ""}
        </p>
        {order.status === "paid" ? (
          <p className="mt-1 text-xs text-mut">
            Delivery: {label(fulfilmentLabels, order.fulfillment_status)}
            {order.delivered_at ? ` on ${formatDateTime(order.delivered_at)}` : ""}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {order.test_mode ? <Badge tone="neutral">Test transaction</Badge> : null}
        <StatusBadge status={order.status} label={label(paymentStatusLabels, order.status)} />
      </div>
    </div>
  );
}

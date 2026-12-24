import { useEffect } from "react";
import { useRouter } from "@/app/router";
import { BasketTotals, OrderProcess } from "@/components/commerce";
import {
  Alert,
  ButtonLink,
  Card,
  Container,
  DetailRow,
  EmptyState,
  ErrorState,
  IconCheck,
  IconX,
  LoadingBlock,
  StatusBadge,
} from "@/components/ui";
import { getMyOrderByNumber, type CustomerOrder } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime, formatKES, label, requestStatusLabels, timelineLabels } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { CheckoutSteps } from "./CheckoutSteps";
import { fetchOrderItems, loadCatalogue, type OrderItemRow } from "./data";

interface LoadedOrder {
  order: CustomerOrder;
  items: OrderItemRow[];
  titles: Map<string, string>;
}

async function loadOrder(orderNumber: string): Promise<LoadedOrder | null> {
  const order = await getMyOrderByNumber(orderNumber);
  if (!order) return null;
  const [items, services] = await Promise.all([fetchOrderItems(order.id), loadCatalogue().catch(() => [])]);
  return { order, items, titles: new Map(services.map((service) => [service.key, service.title])) };
}

function OrderDetails({ data }: { data: LoadedOrder }) {
  const { order, items, titles } = data;
  const cancelled = order.status === "cancelled";
  const oneTimeKes = items.filter((item) => item.billing_period !== "monthly").reduce((sum, item) => sum + (item.package_price_kes ?? 0), 0);
  const monthlyKes = items.filter((item) => item.billing_period === "monthly").reduce((sum, item) => sum + (item.package_price_kes ?? 0), 0);

  return (
    <>
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <span
          aria-hidden="true"
          className={cancelled ? "grid size-14 shrink-0 place-items-center rounded-full bg-card text-mut" : "grid size-14 shrink-0 place-items-center rounded-full bg-ok-soft text-ok"}
        >
          {cancelled ? <IconX size={28} /> : <IconCheck size={28} />}
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-[30px]">{cancelled ? "Order cancelled" : "Order received"}</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-mut">
            {cancelled
              ? "This order was cancelled before Venus started work. Nothing was charged."
              : "Thank you. Venus will review your requirements and follow up using the contact details you provided. No payment is taken when you submit a quotation request."}
          </p>
          <p className="mt-4 flex flex-wrap items-center gap-3">
            <span className="rounded-xl border border-line bg-card px-3 py-1.5 font-mono text-base font-semibold tracking-wide text-ink">
              {order.order_number}
            </span>
            <StatusBadge status={order.status} label={cancelled ? "Cancelled" : "Submitted"} />
          </p>
        </div>
      </div>

      <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div className="grid min-w-0 gap-8">
          <Card>
            <div className="p-5 sm:p-6">
              <h2 className="text-lg font-semibold tracking-tight text-ink">Services in this order</h2>
              {items.length === 0 ? (
                <p className="mt-3 text-sm text-mut">
                  This order includes {order.item_count} {order.item_count === 1 ? "service" : "services"}. Their details are in your workspace.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-line">
                  {items.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-4">
                      <div className="min-w-0">
                        <p className="font-semibold text-ink">{titles.get(item.service) ?? label({}, item.service)}</p>
                        <p className="mt-0.5 text-sm text-mut">
                          {item.package_name ? `${item.package_name} package` : "Priced in your quotation"}
                          {" · "}
                          {item.timeline ? label(timelineLabels, item.timeline) : "No timeline preference"}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1.5 text-right">
                        <span className="text-sm font-semibold text-ink">
                          {item.package_price_kes === null ? "Quoted later" : formatKES(item.package_price_kes)}
                          {item.billing_period === "monthly" && item.package_price_kes !== null ? (
                            <span className="font-normal text-mut"> / month</span>
                          ) : null}
                        </span>
                        <StatusBadge status={item.status} label={label(requestStatusLabels, item.status)} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>

          {!cancelled ? (
            <section aria-labelledby="next-steps">
              <h2 id="next-steps" className="text-lg font-semibold tracking-tight text-ink">
                What happens next
              </h2>
              <OrderProcess compact current={1} className="mt-5 sm:grid-cols-2" />
            </section>
          ) : null}
        </div>

        <aside className="grid gap-4 lg:sticky lg:top-24">
          <Card>
            <div className="p-5 sm:p-6">
              <h2 className="text-base font-semibold text-ink">Order summary</h2>
              <dl className="mt-2 divide-y divide-line">
                <DetailRow label="Placed">{formatDateTime(order.created_at)}</DetailRow>
                <DetailRow label="Contact">{order.contact_name}</DetailRow>
                <DetailRow label="Email">
                  <span className="break-all">{order.contact_email}</span>
                </DetailRow>
                {order.contact_phone ? <DetailRow label="Phone">{order.contact_phone}</DetailRow> : null}
                {order.company ? <DetailRow label="Company">{order.company}</DetailRow> : null}
              </dl>
              {items.length > 0 ? (
                <BasketTotals
                  className="mt-3 border-t border-line pt-1"
                  count={items.length}
                  oneTimeKes={oneTimeKes}
                  monthlyKes={monthlyKes}
                  hasOneTime={items.some((item) => item.billing_period !== "monthly")}
                  hasMonthly={items.some((item) => item.billing_period === "monthly")}
                />
              ) : null}
              {order.notes ? (
                <div className="mt-4 rounded-xl border border-line bg-card p-3 text-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-mut">Order notes</p>
                  <p className="mt-1 whitespace-pre-line text-ink">{order.notes}</p>
                </div>
              ) : null}
            </div>
          </Card>
          <div className="grid gap-2">
            <ButtonLink to="/workspace/orders">View my orders</ButtonLink>
            <ButtonLink to="/workspace/requests" variant="secondary">
              Track service requests
            </ButtonLink>
            <ButtonLink to="/services" variant="ghost">
              Browse more services
            </ButtonLink>
          </div>
        </aside>
      </div>
    </>
  );
}

export default function ConfirmationPage() {
  const { params } = useRouter();
  const { status, user } = useAuth();
  const orderNumber = (params.get("order") ?? "").trim().toUpperCase();
  const userId = user?.id ?? null;
  const result = useAsync(
    () => (userId && orderNumber ? loadOrder(orderNumber) : Promise.resolve(undefined)),
    [orderNumber, userId],
  );

  useEffect(() => {
    if (result.data?.order) document.title = `Order ${result.data.order.order_number} | Venus`;
  }, [result.data]);

  const nextPath = `/checkout/confirmation?order=${encodeURIComponent(orderNumber)}`;

  let content;
  if (!orderNumber) {
    content = (
      <EmptyState title="No order selected" action={<ButtonLink to="/workspace/orders">View my orders</ButtonLink>}>
        Open an order from your workspace to see its details.
      </EmptyState>
    );
  } else if (status === "loading" || (userId && result.loading && !result.data)) {
    content = <LoadingBlock label="Loading your order" rows={2} />;
  } else if (status === "signed_out" || !userId) {
    content = (
      <Alert
        tone="info"
        title="Sign in to view this order"
        action={<ButtonLink to={`/login?next=${encodeURIComponent(nextPath)}`}>Log in</ButtonLink>}
      >
        Orders are only visible to the account that placed them.
      </Alert>
    );
  } else if (result.error && !result.data) {
    content = <ErrorState error={result.error} onRetry={result.reload} />;
  } else if (!result.data) {
    content = (
      <EmptyState
        title="We couldn't find that order"
        action={<ButtonLink to="/workspace/orders">View my orders</ButtonLink>}
      >
        Check the order number, or open the order from your workspace. Orders are only visible to the account that placed them.
      </EmptyState>
    );
  } else {
    content = <OrderDetails data={result.data} />;
  }

  return (
    <Container className="py-10 sm:py-14">
      <CheckoutSteps current={2} className="mb-8" />
      {content}
    </Container>
  );
}

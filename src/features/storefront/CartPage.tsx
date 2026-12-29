import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useRouter } from "@/app/router";
import { BasketTotals, BillingBadge, PriceTag, ServiceIcon } from "@/components/commerce";
import {
  Alert,
  Button,
  ButtonLink,
  Card,
  Container,
  Dialog,
  EmptyState,
  Field,
  IconArrowRight,
  IconCart,
  IconPlus,
  IconTrash,
  PageHeader,
  Select,
  Textarea,
  useToast,
} from "@/components/ui";
import {
  CART_ISSUE_MESSAGES,
  CART_LIMIT,
  cartTotals,
  clearCart,
  findCartIssues,
  refreshCartSnapshots,
  removeFromCart,
  REQUIREMENTS_MAX,
  REQUIREMENTS_MIN,
  TIMELINES,
  updateCartItem,
  useCart,
  validateCart,
  type CartIssue,
  type CartItem,
  type Timeline,
} from "@/lib/cart";
import { formatNumber, timelineLabels } from "@/lib/format";
import { CheckoutSteps } from "./CheckoutSteps";
import { serviceHref, useCatalogue } from "./data";
import { DeviceCartPanel } from "./DeviceCartPanel";
import { useProductCart } from "@/lib/product-cart";

function CartLine({
  item,
  problem,
  issue,
  onRemove,
}: {
  item: CartItem;
  problem: string | null;
  issue: CartIssue | undefined;
  onRemove: (item: CartItem) => void;
}) {
  const length = item.requirements.trim().length;
  return (
    <Card data-cart-item={item.id} className="p-5 sm:p-6">
      <div className="flex gap-4">
        <ServiceIcon icon={item.serviceIcon} size="sm" className="hidden sm:grid" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-ink">
                <Link to={serviceHref(item.serviceKey, item.packageName)} className="hover:underline">
                  {item.serviceTitle}
                </Link>
              </h2>
              <p className="mt-0.5 text-sm text-mut">
                {item.packageName ? `${item.packageName} package` : "Scope and price set in your quotation"}
              </p>
            </div>
            <div className="flex flex-col items-start gap-1 sm:items-end">
              {item.billingCadence ? (
                <>
                  <PriceTag amount={item.priceKes} period={item.billingCadence} size="sm" />
                  <BillingBadge period={item.billingCadence} />
                </>
              ) : (
                <span className="text-xs text-mut">Checking current pricing…</span>
              )}
            </div>
          </div>

          {issue ? (
            <Alert tone="warning" className="mt-4">
              {CART_ISSUE_MESSAGES[issue]}
            </Alert>
          ) : null}

          <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_200px]">
            <Field
              label="Your requirements"
              hint={`${formatNumber(length)} / ${formatNumber(REQUIREMENTS_MAX)} characters, minimum ${REQUIREMENTS_MIN}.`}
              error={problem}
            >
              {({ id, describedBy, invalid }) => (
                <Textarea
                  id={id}
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                  rows={4}
                  maxLength={REQUIREMENTS_MAX}
                  value={item.requirements}
                  onChange={(event) => updateCartItem(item.id, { requirements: event.target.value })}
                />
              )}
            </Field>
            <Field label="Timeline" optional>
              {({ id, describedBy }) => (
                <Select
                  id={id}
                  aria-describedby={describedBy}
                  value={item.timeline}
                  onChange={(event) => updateCartItem(item.id, { timeline: event.target.value as Timeline | "" })}
                >
                  <option value="">No preference</option>
                  {TIMELINES.map((value) => (
                    <option key={value} value={value}>
                      {timelineLabels[value]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>

          <div className="mt-3 flex justify-end">
            <Button variant="ghost" size="sm" onClick={() => onRemove(item)}>
              <IconTrash size={16} />
              Remove<span className="sr-only"> {item.serviceTitle}</span>
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

export default function CartPage() {
  const items = useCart();
  const productCart = useProductCart();
  const hasDeviceItems = productCart.purchaseItems.length > 0 || productCart.quoteItems.length > 0;
  const { navigate } = useRouter();
  const toast = useToast();
  const { data: catalogue } = useCatalogue();
  const [attempted, setAttempted] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const headingRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (catalogue) refreshCartSnapshots(catalogue);
  }, [catalogue]);

  const issues = useMemo(() => (catalogue ? findCartIssues(items, catalogue) : {}), [items, catalogue]);
  const problems = useMemo(() => validateCart(items), [items]);
  const totals = cartTotals(items);
  const pricingReady = Boolean(catalogue) && items.every((item) => item.billingCadence !== null);
  const blockingIds = items.filter((item) => problems[item.id] || issues[item.id]).map((item) => item.id);

  const proceed = () => {
    if (!pricingReady) {
      toast("Venus is checking the current service catalogue. Please wait and try again.");
      return;
    }
    if (blockingIds.length > 0) {
      setAttempted(true);
      const element = document.querySelector<HTMLElement>(`[data-cart-item="${CSS.escape(blockingIds[0])}"]`);
      element?.scrollIntoView({ block: "center" });
      (element?.querySelector("textarea") ?? element?.querySelector("button"))?.focus({ preventScroll: true });
      return;
    }
    navigate("/checkout");
  };

  const remove = (item: CartItem) => {
    removeFromCart(item.id);
    toast(`${item.serviceTitle}${item.packageName ? ` (${item.packageName})` : ""} removed from your basket.`);
    headingRef.current?.focus();
  };

  const header = (
    <div ref={headingRef} tabIndex={-1} className="outline-none">
      <CheckoutSteps current={0} className="mb-6" />
      <PageHeader
        eyebrow="Your order"
        title="Request basket"
        description="Review your services and requirements. Submitting sends them to Venus for review; nothing is charged until you receive an approved quotation."
      />
    </div>
  );

  if (items.length === 0) {
    return (
      <Container className="py-10 sm:py-14">
        {header}
        <DeviceCartPanel />
        {!hasDeviceItems ? <EmptyState
          className="mt-8"
          icon={<IconCart />}
          title="Your request basket is empty"
          action={<ButtonLink to="/services">Browse services</ButtonLink>}
        >
          Choose a service and package to start an order. Nothing is charged until you approve a quotation.
        </EmptyState> : null}
      </Container>
    );
  }

  const issueCount = Object.keys(issues).length;

  return (
    <Container className="py-10 sm:py-14">
      {header}
      <DeviceCartPanel />

      {!pricingReady ? (
        <Alert tone="info" title="Checking current service details" className="mt-6">
          Venus is refreshing package prices and billing periods before checkout.
        </Alert>
      ) : null}

      {issueCount > 0 ? (
        <Alert tone="warning" title="Some services have changed" className="mt-6">
          {issueCount === 1 ? "One item" : `${issueCount} items`} in your basket can no longer be ordered as selected. Remove{" "}
          {issueCount === 1 ? "it" : "them"} to continue.
        </Alert>
      ) : null}

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <ul className="grid gap-4" aria-label="Services in your basket">
          {items.map((item) => (
            <li key={item.id}>
              <CartLine item={item} problem={attempted ? problems[item.id] ?? null : null} issue={issues[item.id]} onRemove={remove} />
            </li>
          ))}
        </ul>

        <aside className="lg:sticky lg:top-24" aria-labelledby="basket-summary">
          <Card>
            <div className="p-5 sm:p-6">
              <h2 id="basket-summary" className="text-lg font-semibold tracking-tight text-ink">
                Summary
              </h2>
              {pricingReady ? (
                <BasketTotals
                  className="mt-3"
                  count={totals.count}
                  oneTimeKes={totals.oneTimeKes}
                  monthlyKes={totals.monthlyKes}
                  hasOneTime={items.some((item) => item.billingCadence === "one_time")}
                  hasMonthly={items.some((item) => item.billingCadence === "monthly")}
                />
              ) : (
                <p className="mt-3 text-sm text-mut">Refreshing current catalogue pricing…</p>
              )}
              {attempted && blockingIds.length > 0 ? (
                <Alert tone="warning" className="mt-4">
                  Complete the highlighted details before continuing.
                </Alert>
              ) : null}
              <Button size="lg" className="mt-5 w-full" onClick={proceed} disabled={!pricingReady || blockingIds.length > 0}>
                Continue
                <IconArrowRight size={18} />
              </Button>
              <p className="mt-3 text-center text-xs text-mut">No payment is taken now.</p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3 text-sm sm:px-6">
              <span className="text-mut">
                {items.length} of {CART_LIMIT} services
              </span>
              <Button variant="link" className="text-sm" onClick={() => setConfirmClear(true)}>
                Clear basket
              </Button>
            </div>
          </Card>
          {items.length < CART_LIMIT ? (
            <ButtonLink to="/services" variant="secondary" className="mt-4 w-full">
              <IconPlus size={18} />
              Add another service
            </ButtonLink>
          ) : (
            <p className="mt-4 text-sm leading-relaxed text-mut">
              One order can include up to {CART_LIMIT} services. Submit this basket, then start another order for anything else.
            </p>
          )}
        </aside>
      </div>

      <Dialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Clear your basket?"
        description="This removes every service and the requirements you wrote. It cannot be undone."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmClear(false)}>
              Keep my basket
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                clearCart();
                setConfirmClear(false);
                toast("Your request basket is now empty.");
              }}
            >
              Clear basket
            </Button>
          </>
        }
      />
    </Container>
  );
}

import type { User } from "@supabase/supabase-js";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useRouter } from "@/app/router";
import { BasketTotals } from "@/components/commerce";
import {
  Alert,
  Button,
  ButtonLink,
  Card,
  Checkbox,
  Container,
  EmptyState,
  Field,
  IconCart,
  Input,
  LoadingBlock,
  PageHeader,
  Spinner,
  Textarea,
} from "@/components/ui";
import { submitServiceOrder, getWorkspaceSettings, type WorkspaceSettings } from "@/lib/api";
import { useAuth, type Profile } from "@/lib/auth";
import {
  cartTotals,
  clearCart,
  findCartIssues,
  refreshCartSnapshots,
  toOrderItems,
  useCart,
  validateCart,
  type CartIssue,
  type CartItem,
} from "@/lib/cart";
import { toUserError } from "@/lib/errors";
import { formatKES, formatNumber, timelineLabels } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { CheckoutSteps } from "./CheckoutSteps";
import { fetchOwnCompanyName, useCatalogue } from "./data";

const NAME_MAX = 120;
const COMPANY_MAX = 120;
const NOTES_MAX = 2000;
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_PATTERN = /^\+?[0-9 ]{9,18}$/;

type FieldName = "name" | "email" | "phone" | "company" | "notes" | "agree";
type FieldErrors = Partial<Record<FieldName, string>>;

interface ContactValues {
  name: string;
  email: string;
  phone: string;
  company: string;
  notes: string;
  agree: boolean;
}

/** Mirrors the checks in public.submit_service_order so mistakes are caught before sending. */
function validateContact(values: ContactValues): FieldErrors {
  const errors: FieldErrors = {};
  const name = values.name.trim();
  const email = values.email.trim();
  const phone = values.phone.trim();
  if (name.length < 2 || name.length > NAME_MAX) errors.name = "Enter your full name (2 to 120 characters).";
  if (!EMAIL_PATTERN.test(email) || email.length > 254) errors.email = "Enter a valid email address.";
  if (phone && !PHONE_PATTERN.test(phone)) errors.phone = "Enter a valid phone number, for example +254 712 345 678.";
  if (values.company.trim().length > COMPANY_MAX) errors.company = "Keep the company name under 120 characters.";
  if (values.notes.trim().length > NOTES_MAX) errors.notes = "Keep the order notes under 2,000 characters.";
  if (!values.agree) errors.agree = "Confirm that you understand how quotations and payments work.";
  return errors;
}

function OrderSummary({ items, footer }: { items: CartItem[]; footer?: ReactNode }) {
  const totals = cartTotals(items);
  const pricingReady = items.every((item) => item.billingCadence !== null);
  return (
    <Card>
      <div className="p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight text-ink">Your order</h2>
          <Link to="/cart" className="text-sm font-semibold text-link hover:underline">
            Edit basket
          </Link>
        </div>
        <ul className="mt-3 divide-y divide-line">
          {items.map((item) => (
            <li key={item.id} className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">{item.serviceTitle}</p>
                <p className="mt-0.5 text-xs text-mut">
                  {item.packageName ? `${item.packageName} package` : "Priced in your quotation"}
                  {" · "}
                  {item.timeline ? timelineLabels[item.timeline] : "No timeline preference"}
                </p>
              </div>
              <p className="shrink-0 text-right text-sm font-semibold text-ink">
                {item.billingCadence === null ? "Checking…" : item.priceKes === null ? "—" : formatKES(item.priceKes)}
                {item.billingCadence === "monthly" && item.priceKes !== null ? (
                  <span className="block text-xs font-normal text-mut">per month</span>
                ) : null}
              </p>
            </li>
          ))}
        </ul>
        {pricingReady ? (
          <BasketTotals
            className="mt-2 border-t border-line pt-1"
            count={totals.count}
            oneTimeKes={totals.oneTimeKes}
            monthlyKes={totals.monthlyKes}
            hasOneTime={items.some((item) => item.billingCadence === "one_time")}
            hasMonthly={items.some((item) => item.billingCadence === "monthly")}
          />
        ) : (
          <p className="mt-2 border-t border-line pt-3 text-sm text-mut">Refreshing current catalogue pricing…</p>
        )}
      </div>
      {footer}
    </Card>
  );
}

function CheckoutForm({
  items,
  user,
  profile,
  settings,
  basketBlocked,
  onSubmitted,
}: {
  items: CartItem[];
  user: User;
  profile: Profile | null;
  settings: WorkspaceSettings | null | undefined;
  basketBlocked: boolean;
  onSubmitted: (orderNumber: string) => void;
}) {
  const [values, setValues] = useState<ContactValues>(() => ({
    name: [profile?.first_name, profile?.last_name].filter(Boolean).join(" ").trim(),
    email: user.email ?? "",
    phone: "",
    company: "",
    notes: "",
    agree: false,
  }));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const paused = settings?.accept_service_orders === false;

  useEffect(() => {
    let active = true;
    void fetchOwnCompanyName(user.id).then((company) => {
      if (active && company) setValues((current) => (current.company ? current : { ...current, company }));
    });
    return () => {
      active = false;
    };
  }, [user.id]);

  const update = <K extends keyof ContactValues>(field: K, value: ContactValues[K]) => {
    setValues((current) => ({ ...current, [field]: value }));
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current || paused) return;
    const nextErrors = validateContact(values);
    setErrors(nextErrors);
    if (basketBlocked) {
      setFormError("Some services in your basket need attention before you can submit. Open your basket to fix them.");
      window.requestAnimationFrame(() => errorRef.current?.focus());
      return;
    }
    const firstInvalid = (Object.keys(nextErrors) as FieldName[])[0];
    if (firstInvalid) {
      setFormError(null);
      formRef.current?.querySelector<HTMLElement>(`[data-field="${firstInvalid}"]`)?.focus();
      return;
    }
    submitting.current = true;
    setBusy(true);
    setFormError(null);
    try {
      const result = await submitServiceOrder(
        toOrderItems(items),
        {
          name: values.name.trim(),
          email: values.email.trim(),
          phone: values.phone.trim() || undefined,
          company: values.company.trim() || undefined,
        },
        values.notes.trim(),
      );
      onSubmitted(result.order_number);
    } catch (failure) {
      submitting.current = false;
      setBusy(false);
      setFormError(toUserError(failure, "Your order could not be submitted. Please try again.").message);
      window.requestAnimationFrame(() => errorRef.current?.focus());
    }
  };

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="grid gap-6" aria-busy={busy || undefined}>
      {paused ? (
        <Alert tone="warning" title="New orders are paused">
          {settings?.order_notice || "Venus is not accepting new service orders right now. Your basket is saved on this device, so you can submit it later."}
        </Alert>
      ) : settings?.order_notice ? (
        <Alert tone="info">{settings.order_notice}</Alert>
      ) : null}

      <Card>
        <div className="grid gap-5 p-5 sm:p-6">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-ink">Contact details</h2>
            <p className="mt-1 text-sm text-mut">Venus uses these details to discuss this order with you.</p>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Full name" error={errors.name}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  data-field="name"
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                  autoComplete="name"
                  maxLength={NAME_MAX}
                  value={values.name}
                  onChange={(event) => update("name", event.target.value)}
                />
              )}
            </Field>
            <Field label="Email address" error={errors.email}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  data-field="email"
                  type="email"
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                  autoComplete="email"
                  maxLength={254}
                  value={values.email}
                  onChange={(event) => update("email", event.target.value)}
                />
              )}
            </Field>
            <Field label="Phone number" optional hint="Include the country code, for example +254 712 345 678." error={errors.phone}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  data-field="phone"
                  type="tel"
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                  autoComplete="tel"
                  maxLength={18}
                  value={values.phone}
                  onChange={(event) => update("phone", event.target.value)}
                />
              )}
            </Field>
            <Field label="Company or organisation" optional error={errors.company}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  data-field="company"
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                  autoComplete="organization"
                  maxLength={COMPANY_MAX}
                  value={values.company}
                  onChange={(event) => update("company", event.target.value)}
                />
              )}
            </Field>
          </div>
          <Field
            label="Order notes"
            optional
            hint={`Anything that applies to the whole order. ${formatNumber(values.notes.trim().length)} / ${formatNumber(NOTES_MAX)} characters.`}
            error={errors.notes}
          >
            {({ id, describedBy, invalid }) => (
              <Textarea
                id={id}
                data-field="notes"
                aria-describedby={describedBy}
                aria-invalid={invalid}
                rows={3}
                maxLength={NOTES_MAX}
                value={values.notes}
                onChange={(event) => update("notes", event.target.value)}
              />
            )}
          </Field>
        </div>
      </Card>

      <Card>
        <div className="grid gap-5 p-5 sm:p-6">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-ink">Before you submit</h2>
            <ul className="mt-2 grid gap-1.5 text-sm leading-relaxed text-mut">
              <li>Prices in your basket are indicative. Venus reviews your requirements and sends an approved quotation.</li>
              <li>Nothing is charged now. After you approve the written quotation, Venus confirms the payment method and instructions directly with you.</li>
              <li>Venus follows up by email or phone. If you have an account, you can also review your request in your workspace.</li>
            </ul>
          </div>
          <div className="grid gap-1.5">
            <Checkbox
              data-field="agree"
              checked={values.agree}
              onChange={(event) => update("agree", event.target.checked)}
              aria-invalid={Boolean(errors.agree)}
              aria-describedby={errors.agree ? "checkout-agree-error" : undefined}
              label={
                <>
                  I understand that these prices are indicative and that no payment is taken when I submit this request. Venus will confirm any payment instructions directly after I accept the written quotation. I
                  agree to the Venus{" "}
                  <Link to="/legal/terms" target="_blank" rel="noopener" className="font-semibold text-link underline">
                    Terms &amp; Conditions
                  </Link>{" "}
                  and{" "}
                  <Link to="/legal/privacy" target="_blank" rel="noopener" className="font-semibold text-link underline">
                    Privacy Policy
                  </Link>
                  .
                </>
              }
            />
            {errors.agree ? (
              <p id="checkout-agree-error" className="pl-7.5 text-xs font-medium text-er">
                {errors.agree}
              </p>
            ) : null}
          </div>

          {formError ? (
            <div ref={errorRef} tabIndex={-1} className="outline-none">
              <Alert
                tone="danger"
                title="Your order was not submitted"
                action={
                  basketBlocked ? (
                    <ButtonLink to="/cart" size="sm" variant="secondary">
                      Open basket
                    </ButtonLink>
                  ) : undefined
                }
              >
                {formError}
              </Alert>
            </div>
          ) : null}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button type="submit" size="lg" loading={busy} disabled={paused}>
              {busy ? "Submitting…" : "Submit order for review"}
            </Button>
            <p className="text-xs text-mut">Submitting creates one service request per item for Venus to review.</p>
          </div>
        </div>
      </Card>
    </form>
  );
}

export default function CheckoutPage() {
  const items = useCart();
  const { status, user, profile } = useAuth();
  const { navigate } = useRouter();
  const { data: catalogue } = useCatalogue();
  const settings = useAsync(getWorkspaceSettings, []);
  const [submittedOrder, setSubmittedOrder] = useState<string | null>(null);

  useEffect(() => {
    if (catalogue) refreshCartSnapshots(catalogue);
  }, [catalogue]);

  const issues: Record<string, CartIssue> = useMemo(() => (catalogue ? findCartIssues(items, catalogue) : {}), [items, catalogue]);
  const problems = useMemo(() => validateCart(items), [items]);
  const pricingReady = Boolean(catalogue) && items.every((item) => item.billingCadence !== null);
  const basketBlocked = !pricingReady || Object.keys(issues).length > 0 || Object.keys(problems).length > 0;

  const onSubmitted = (orderNumber: string) => {
    setSubmittedOrder(orderNumber);
    navigate(`/checkout/confirmation?order=${encodeURIComponent(orderNumber)}`, { replace: true });
    clearCart();
  };

  if (submittedOrder) {
    return (
      <Container className="grid min-h-[50vh] place-items-center py-16">
        <Spinner label="Opening your order confirmation" />
      </Container>
    );
  }

  const header = (
    <>
      <CheckoutSteps current={1} className="mb-6" />
      <PageHeader
        eyebrow="Your order"
        title="Submit your order"
        description="Send your requirements to Venus for review. You will receive an approved quotation before any payment."
      />
    </>
  );

  if (items.length === 0) {
    return (
      <Container className="py-10 sm:py-14">
        {header}
        <EmptyState
          className="mt-8"
          icon={<IconCart />}
          title="Your request basket is empty"
          action={<ButtonLink to="/services">Browse services</ButtonLink>}
        >
          Add at least one service before submitting an order.
        </EmptyState>
      </Container>
    );
  }

  return (
    <Container className="py-10 sm:py-14">
      {header}

      {!pricingReady ? (
        <Alert tone="info" title="Checking current service details" className="mt-6">
          Venus is refreshing package prices and billing periods before you submit.
        </Alert>
      ) : null}

      {basketBlocked && pricingReady ? (
        <Alert
          tone="warning"
          title="Your basket needs attention"
          className="mt-6"
          action={
            <ButtonLink to="/cart" size="sm" variant="secondary">
              Open basket
            </ButtonLink>
          }
        >
          {Object.keys(issues).length > 0
            ? "Some services in your basket have changed and can no longer be ordered as selected."
            : "Each service needs a description of at least 20 characters before you can submit."}
        </Alert>
      ) : null}

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="min-w-0">
          {status === "loading" ? (
            <Card className="p-6">
              <LoadingBlock label="Checking your session" rows={2} />
            </Card>
          ) : status === "signed_out" || !user ? (
            <Card className="p-6 sm:p-8">
              <h2 className="text-lg font-semibold tracking-tight text-ink">Sign in to submit your order</h2>
              <p className="mt-2 text-sm leading-relaxed text-mut">
                Your basket is saved on this device. Log in or create a Venus account to send it for review, then follow the quotation and
                payments from your workspace.
              </p>
              <div className="mt-5 flex flex-wrap gap-3">
                <ButtonLink to={`/login?next=${encodeURIComponent("/checkout")}`}>Log in</ButtonLink>
                <ButtonLink to={`/signup?next=${encodeURIComponent("/checkout")}`} variant="secondary">
                  Create an account
                </ButtonLink>
              </div>
            </Card>
          ) : (
            <CheckoutForm
              items={items}
              user={user}
              profile={profile}
              settings={settings.data}
              basketBlocked={basketBlocked}
              onSubmitted={onSubmitted}
            />
          )}
        </div>
        <aside className="lg:sticky lg:top-24">
          <OrderSummary items={items} />
        </aside>
      </div>
    </Container>
  );
}

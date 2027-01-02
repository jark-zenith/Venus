import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useRouter } from "@/app/router";
import { BillingBadge, OrderProcess, PriceTag, ServiceIcon } from "@/components/commerce";
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  Container,
  EmptyState,
  ErrorState,
  Field,
  IconArrowRight,
  IconCart,
  IconCheck,
  LoadingBlock,
  Select,
  Textarea,
  useToast,
} from "@/components/ui";
import { addToCart, CART_LIMIT, isInCart, REQUIREMENTS_MAX, REQUIREMENTS_MIN, TIMELINES, useCart, type Timeline } from "@/lib/cart";
import { startingPrice, type Service } from "@/lib/catalog";
import { formatNumber, timelineLabels } from "@/lib/format";
import { cn } from "@/lib/utils";
import { serviceHref, useCatalogue } from "./data";

type Outcome = { kind: "added" | "duplicate" | "full"; label: string } | null;

function NotFound() {
  return (
    <Container className="py-16">
      <EmptyState
        title="We couldn't find that service"
        action={<ButtonLink to="/services">Browse all services</ButtonLink>}
      >
        It may have been renamed or is no longer offered online. The current catalogue lists every service you can order.
      </EmptyState>
    </Container>
  );
}

function OtherServices({ services }: { services: Service[] }) {
  if (services.length === 0) return null;
  return (
    <section className="border-t border-line bg-card/60">
      <Container className="py-12">
        <h2 className="text-lg font-semibold tracking-tight text-ink">Other services</h2>
        <ul className="mt-5 grid gap-4 sm:grid-cols-3">
          {services.map((service) => (
            <li key={service.key}>
              <Link
                to={serviceHref(service.key)}
                className="flex h-full items-start gap-3 rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-acc/40"
              >
                <ServiceIcon icon={service.icon} size="sm" />
                <span className="min-w-0">
                  <span className="block font-semibold text-ink">{service.title}</span>
                  <PriceTag amount={startingPrice(service)} period={service.billingCadence} from={service.packages.length > 1} size="sm" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

function ServiceDetail({ service, others, initialPackage }: { service: Service; others: Service[]; initialPackage: string | null }) {
  const basket = useCart();
  const toast = useToast();
  const hasPackages = service.packages.length > 0;
  const [selected, setSelected] = useState<string | null>(() => {
    if (!hasPackages) return null;
    if (initialPackage && service.packages.some((pkg) => pkg.name === initialPackage)) return initialPackage;
    return service.packages.length === 1 ? service.packages[0].name : null;
  });
  const [requirements, setRequirements] = useState("");
  const [timeline, setTimeline] = useState<Timeline | "">("");
  const [errors, setErrors] = useState<{ package?: string; requirements?: string }>({});
  const [outcome, setOutcome] = useState<Outcome>(null);
  const packagesRef = useRef<HTMLFieldSetElement>(null);
  const requirementsRef = useRef<HTMLTextAreaElement>(null);

  const selectedPackage = service.packages.find((pkg) => pkg.name === selected) ?? null;
  const full = basket.length >= CART_LIMIT;
  const length = requirements.trim().length;
  const monthly = service.billingCadence === "monthly";

  const choosePackage = (name: string) => {
    setSelected(name);
    setOutcome(null);
    setErrors((current) => ({ ...current, package: undefined }));
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors: { package?: string; requirements?: string } = {};
    if (hasPackages && !selectedPackage) nextErrors.package = "Choose a package first.";
    if (length < REQUIREMENTS_MIN) nextErrors.requirements = `Describe what you need in at least ${REQUIREMENTS_MIN} characters.`;
    else if (length > REQUIREMENTS_MAX) nextErrors.requirements = `Keep this under ${formatNumber(REQUIREMENTS_MAX)} characters.`;
    setErrors(nextErrors);
    if (nextErrors.package) {
      packagesRef.current?.querySelector<HTMLInputElement>('input[type="radio"]')?.focus();
      return;
    }
    if (nextErrors.requirements) {
      requirementsRef.current?.focus();
      return;
    }
    const label = selectedPackage ? `${service.title} (${selectedPackage.name})` : service.title;
    const result = addToCart(
      {
        serviceKey: service.key,
        serviceTitle: service.title,
        serviceIcon: service.icon,
        packageName: selectedPackage?.name ?? null,
        priceKes: selectedPackage?.priceKes ?? null,
        billingCadence: service.billingCadence,
      },
      { requirements: requirements.trim(), timeline },
    );
    if (result.ok) {
      setOutcome({ kind: "added", label });
      setRequirements("");
      setTimeline("");
      toast(`${label} added to your request basket.`, "success");
    } else {
      setOutcome({ kind: result.reason, label });
    }
  };

  return (
    <>
      <section className="border-b border-line bg-card/60">
        <Container className="py-10 sm:py-12">
          <nav aria-label="Breadcrumb" className="text-sm text-mut">
            <ol className="flex flex-wrap items-center gap-1.5">
              <li>
                <Link to="/services" className="hover:text-ink hover:underline">
                  Services
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" className="font-medium text-ink">
                {service.title}
              </li>
            </ol>
          </nav>
          <div className="mt-6 flex flex-col gap-5 sm:flex-row sm:items-start">
            <ServiceIcon icon={service.icon} size="lg" />
            <div className="min-w-0 max-w-3xl">
              <div className="flex flex-wrap items-center gap-2">
                {service.category ? <p className="text-xs font-semibold uppercase tracking-wide text-mut">{service.category}</p> : null}
                <BillingBadge period={service.billingCadence} />
              </div>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink sm:text-[36px] sm:leading-[1.15]">{service.title}</h1>
              <p className="mt-3 text-base leading-relaxed text-mut sm:text-[17px]">{service.description}</p>
              {monthly ? (
                <p className="mt-3 text-sm leading-relaxed text-ink">
                  This is a monthly service: package prices are per month, and your quotation confirms what each month includes.
                </p>
              ) : null}
            </div>
          </div>
        </Container>
      </section>

      <Container className="grid gap-10 py-10 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        <div className="min-w-0">
          {hasPackages ? (
            <fieldset ref={packagesRef} aria-describedby={errors.package ? "package-error" : undefined}>
              <legend className="text-xl font-semibold tracking-tight text-ink">Choose a package</legend>
              <p className="mt-1 text-sm text-mut">
                Prices are indicative{monthly ? " and per month" : ""}. Venus confirms the final scope and price in your quotation.
              </p>
              <div className={cn("mt-5 grid gap-4", service.packages.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2")}>
                {service.packages.map((pkg) => {
                  const checked = selected === pkg.name;
                  const inBasket = isInCart(basket, service.key, pkg.name);
                  return (
                    <label
                      key={pkg.name}
                      className={cn(
                        "flex cursor-pointer flex-col rounded-2xl border bg-surface p-5 transition-colors",
                        checked ? "border-acc ring-2 ring-acc/25" : "border-line hover:border-acc/50",
                      )}
                    >
                      <span className="flex items-center justify-between gap-3">
                        <span className="text-base font-semibold text-ink">{pkg.name}</span>
                        <input
                          type="radio"
                          name="package"
                          value={pkg.name}
                          checked={checked}
                          onChange={() => choosePackage(pkg.name)}
                          className="size-4.5 shrink-0 accent-[#2f63d9]"
                        />
                      </span>
                      <PriceTag amount={pkg.priceKes} period={service.billingCadence} className="mt-3" />
                      <span className="mt-2 flex-1 text-sm leading-relaxed text-mut">
                        {pkg.description || "Scope confirmed in your quotation."}
                      </span>
                      {inBasket ? (
                        <Badge tone="success" className="mt-4 self-start">
                          <IconCheck size={12} />
                          In your basket
                        </Badge>
                      ) : null}
                    </label>
                  );
                })}
              </div>
              {errors.package ? (
                <p id="package-error" className="mt-3 text-sm font-medium text-er">
                  {errors.package}
                </p>
              ) : null}
            </fieldset>
          ) : (
            <Alert tone="info" title="Priced in your quotation">
              This service has no fixed packages. Describe what you need and Venus will quote it for you.
            </Alert>
          )}

          {service.packages.length > 1 ? (
            <p className="mt-5 text-sm">
              <Link to={`/services/compare?service=${encodeURIComponent(service.key)}`} className="font-semibold text-link hover:underline">
                Compare these packages side by side
              </Link>
            </p>
          ) : null}

          <section className="mt-12" aria-labelledby="process-heading">
            <h2 id="process-heading" className="text-xl font-semibold tracking-tight text-ink">
              What happens after you submit
            </h2>
            <p className="mt-1 text-sm text-mut">Venus will follow up by email or phone and confirm the next steps directly with you.</p>
            <OrderProcess compact className="mt-6 sm:grid-cols-2" current={0} />
          </section>
        </div>

        <aside className="lg:sticky lg:top-24">
          <Card>
            <form onSubmit={onSubmit} noValidate className="grid gap-5 p-5 sm:p-6">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-ink">Add to your request basket</h2>
                <p className="mt-1 text-sm text-mut">No payment is taken now.</p>
              </div>

              <div className="rounded-xl border border-line bg-card px-4 py-3 text-sm" aria-live="polite">
                {selectedPackage ? (
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-semibold text-ink">{selectedPackage.name} package</span>
                    <PriceTag amount={selectedPackage.priceKes} period={service.billingCadence} size="sm" />
                  </div>
                ) : hasPackages ? (
                  <span className="text-mut">Choose a package to continue.</span>
                ) : (
                  <span className="text-mut">Venus will price this service in your quotation.</span>
                )}
              </div>

              <Field
                label="What do you need?"
                hint={
                  <>
                    Goals, pages or features, and any deadline. {formatNumber(length)} / {formatNumber(REQUIREMENTS_MAX)} characters
                    {length < REQUIREMENTS_MIN ? ` (minimum ${REQUIREMENTS_MIN})` : ""}.
                  </>
                }
                error={errors.requirements}
              >
                {({ id, describedBy, invalid }) => (
                  <Textarea
                    ref={requirementsRef}
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    rows={6}
                    maxLength={REQUIREMENTS_MAX}
                    value={requirements}
                    onChange={(event) => {
                      setRequirements(event.target.value);
                      if (errors.requirements) setErrors((current) => ({ ...current, requirements: undefined }));
                    }}
                    placeholder="For example: a five-page company website with a contact form and WhatsApp button."
                  />
                )}
              </Field>

              <Field label="Timeline" optional>
                {({ id, describedBy }) => (
                  <Select
                    id={id}
                    aria-describedby={describedBy}
                    value={timeline}
                    onChange={(event) => setTimeline(event.target.value as Timeline | "")}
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

              {outcome?.kind === "added" ? (
                <Alert
                  tone="success"
                  title="Added to your basket"
                  action={
                    <div className="flex flex-wrap gap-2">
                      <ButtonLink to="/cart" size="sm">
                        Review basket ({basket.length})
                      </ButtonLink>
                      <ButtonLink to="/services" size="sm" variant="secondary">
                        Browse services
                      </ButtonLink>
                    </div>
                  }
                >
                  {outcome.label} is waiting in your request basket.
                </Alert>
              ) : outcome?.kind === "duplicate" ? (
                <Alert
                  tone="info"
                  title="Already in your basket"
                  action={
                    <ButtonLink to="/cart" size="sm" variant="secondary">
                      Edit it in your basket
                    </ButtonLink>
                  }
                >
                  {outcome.label} is already in your basket. You can update its details there.
                </Alert>
              ) : null}

              {full && outcome?.kind !== "added" ? (
                <Alert
                  tone="warning"
                  title="Your basket is full"
                  action={
                    <ButtonLink to="/cart" size="sm" variant="secondary">
                      Go to basket
                    </ButtonLink>
                  }
                >
                  One order can include up to {CART_LIMIT} services. Submit your basket or remove a service first.
                </Alert>
              ) : null}

              <Button type="submit" size="lg" disabled={full}>
                <IconCart size={18} />
                Add to basket
              </Button>
              <ButtonLink to={`/pages/digital-solutions?service=${encodeURIComponent(service.key)}#quote`} variant="secondary">
                Request a quote without an account
              </ButtonLink>
              <p className="text-xs leading-relaxed text-mut">
                You review everything before submitting. Venus then sends an approved quotation. After you accept it, pay through the
                M-Pesa payment link Venus sends with your quote (40/40/20).
              </p>
            </form>
          </Card>
          {basket.length > 0 ? (
            <Link
              to="/cart"
              className="mt-4 flex items-center justify-between rounded-2xl border border-line bg-surface px-5 py-4 text-sm font-semibold text-ink hover:border-acc/40"
            >
              <span>
                Request basket: {basket.length} {basket.length === 1 ? "service" : "services"}
              </span>
              <IconArrowRight size={18} />
            </Link>
          ) : null}
        </aside>
      </Container>

      <OtherServices services={others} />
    </>
  );
}

export default function ServiceDetailPage() {
  const { params } = useRouter();
  const key = (params.get("service") ?? "").trim().toLowerCase();
  const { data: services, error, loading, reload } = useCatalogue();
  const service = services?.find((entry) => entry.key === key);

  useEffect(() => {
    if (service) document.title = `${service.title} | Venus`;
  }, [service]);

  if (error && !services) {
    return (
      <Container className="py-12">
        <ErrorState error={error} onRetry={reload} />
      </Container>
    );
  }
  if (loading && !services) {
    return (
      <Container className="py-12">
        <LoadingBlock label="Loading packages" />
      </Container>
    );
  }
  if (!service) return <NotFound />;

  const others = (services ?? []).filter((entry) => entry.key !== service.key).slice(0, 3);
  return <ServiceDetail key={service.key} service={service} others={others} initialPackage={params.get("package")} />;
}

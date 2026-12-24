import { useMemo, useState } from "react";
import { useRouter } from "@/app/router";
import { BillingBadge, OrderProcess, PriceTag, ServiceIcon } from "@/components/commerce";
import {
  Button,
  ButtonLink,
  Card,
  Container,
  EmptyState,
  ErrorState,
  IconArrowRight,
  IconCheck,
  IconSearch,
  Input,
  Segmented,
  Select,
  Skeleton,
} from "@/components/ui";
import { useCart } from "@/lib/cart";
import { startingPrice, type Service } from "@/lib/catalog";
import { categoriesOf, groupByCategory, matchesSearch, serviceHref, serviceShowcaseImage, useCatalogue, useShopProducts } from "./data";
import { ShowcaseHero } from "./ShowcaseHero";

type BillingFilter = "all" | "one_time" | "monthly";

const BILLING_OPTIONS: ReadonlyArray<{ value: BillingFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "one_time", label: "One-off projects" },
  { value: "monthly", label: "Monthly" },
];



function ServiceCard({ service, inBasket }: { service: Service; inBasket: boolean }) {
  const from = startingPrice(service);
  const [imageFailed, setImageFailed] = useState(false);
  return (
    <Card className="flex h-full flex-col overflow-hidden p-0 transition-all duration-300 hover:-translate-y-1 hover:border-acc/40 hover:shadow-lg">
      <div className="relative aspect-[16/9] overflow-hidden bg-card">
        {!imageFailed ? (
          <img
            src={serviceShowcaseImage(service)}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setImageFailed(true)}
            className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
          />
        ) : (
          <div className="grid h-full place-content-center gap-2 bg-gradient-to-br from-slate-900 to-blue-950 px-6 text-center text-white">
            <span className="text-3xl" aria-hidden="true">{service.icon}</span>
            <span className="text-sm font-semibold">{service.title}</span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/55 via-transparent to-transparent" />
        <span className="absolute bottom-3 left-4 text-xs font-semibold uppercase tracking-[0.14em] text-white">
          {service.category || "Venus digital service"}
        </span>
      </div>
      <div className="flex flex-1 flex-col p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <ServiceIcon icon={service.icon} />
          <div className="flex flex-wrap justify-end gap-1.5">
            <BillingBadge period={service.billingCadence} />
            {inBasket ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2.5 py-0.5 text-xs font-semibold text-ok">
                <IconCheck size={12} />
                In your basket
              </span>
            ) : null}
          </div>
        </div>
        <h3 className="mt-4 text-lg font-semibold tracking-tight text-ink">{service.title}</h3>
        <p className="mt-2 flex-1 text-sm leading-relaxed text-mut">{service.description}</p>
        {service.packages.length > 0 ? (
          <p className="mt-4 text-xs text-mut">
            <span className="font-semibold text-ink">{service.packages.length === 1 ? "1 package" : service.packages.length + " packages"}:</span>{" "}
            {service.packages.map((pkg) => pkg.name).join(" · ")}
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap items-end justify-between gap-3 border-t border-line pt-4">
          <PriceTag amount={from} period={service.billingCadence} from={service.packages.length > 1} size="sm" />
          <ButtonLink to={serviceHref(service.key)} size="sm" variant="secondary">
            View packages<span className="sr-only">: {service.title}</span>
            <IconArrowRight size={16} />
          </ButtonLink>
        </div>
      </div>
    </Card>
  );
}

function CatalogueSkeleton() {
  return (
    <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Loading services">
      {Array.from({ length: 6 }, (_, index) => (
        <Skeleton key={index} className="h-72 rounded-2xl" />
      ))}
    </div>
  );
}

export default function ServicesPage() {
  const { params } = useRouter();
  const { data: services, error, loading, reload } = useCatalogue();
  const { data: products } = useShopProducts();
  const basket = useCart();
  const [query, setQuery] = useState(() => params.get("q") ?? "");
  const [category, setCategory] = useState(() => params.get("category") ?? "all");
  const [billing, setBilling] = useState<BillingFilter>(() => {
    const value = params.get("billing");
    return value === "monthly" || value === "one_time" ? value : "all";
  });

  const categories = useMemo(() => categoriesOf(services ?? []), [services]);
  const activeCategory = category !== "all" && categories.includes(category) ? category : "all";
  const filtered = useMemo(
    () =>
      (services ?? []).filter(
        (service) =>
          (activeCategory === "all" || service.category.trim() === activeCategory) &&
          (billing === "all" || service.billingCadence === billing) &&
          matchesSearch(service, query),
      ),
    [services, activeCategory, billing, query],
  );
  const groups = useMemo(() => groupByCategory(filtered), [filtered]);
  const basketKeys = useMemo(() => new Set(basket.map((item) => item.serviceKey)), [basket]);
  const hasMonthly = (services ?? []).some((service) => service.billingCadence === "monthly");
  const filtering = query.trim() !== "" || activeCategory !== "all" || billing !== "all";

  const clearFilters = () => {
    setQuery("");
    setCategory("all");
    setBilling("all");
  };

  return (
    <>
      <ShowcaseHero services={services ?? []} products={products ?? []} />

      <Container className="py-10 sm:py-12">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-ink">All services</h2>
            {hasMonthly ? (
              <p className="mt-1 text-sm text-mut">
                Services marked <span className="font-semibold text-ink">Billed monthly</span> show a price per month. Everything else is a
                one-off project price.
              </p>
            ) : null}
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative sm:w-64">
              <IconSearch size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-mut" />
              <Input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search services"
                aria-label="Search services"
                className="pl-10"
              />
            </div>
            {categories.length > 1 ? (
              <Select
                value={activeCategory}
                onChange={(event) => setCategory(event.target.value)}
                aria-label="Filter by category"
                className="sm:w-56"
              >
                <option value="all">All categories</option>
                {categories.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Select>
            ) : null}
            {hasMonthly ? <Segmented label="Billing" value={billing} options={BILLING_OPTIONS} onChange={setBilling} /> : null}
          </div>
        </div>

        <div className="mt-8">
          {error && !services ? (
            <ErrorState error={error} onRetry={reload} />
          ) : loading && !services ? (
            <CatalogueSkeleton />
          ) : !services || services.length === 0 ? (
            <EmptyState
              title="No services are listed right now"
              action={
                <ButtonLink to="/pages/contact" variant="secondary">
                  Contact Venus
                </ButtonLink>
              }
            >
              The catalogue is being updated. Contact Venus and we will help you directly.
            </EmptyState>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<IconSearch />}
              title="No services match your filters"
              action={
                <Button variant="secondary" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            >
              Try a different search term or category.
            </EmptyState>
          ) : (
            <>
              <p className="sr-only" role="status">
                {filtering ? `${filtered.length} of ${services.length} services shown` : `${services.length} services`}
              </p>
              <div className="grid gap-10">
                {groups.map((group) => (
                  <section key={group.category ?? "all"} aria-label={group.category ?? undefined}>
                    {group.category ? <h3 className="mb-4 text-base font-semibold text-ink">{group.category}</h3> : null}
                    <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                      {group.services.map((service) => (
                        <li key={service.key}>
                          <ServiceCard service={service} inBasket={basketKeys.has(service.key)} />
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </>
          )}
        </div>
      </Container>

      <section className="border-y border-line bg-card/60">
        <Container className="py-12">
          <h2 className="text-xl font-semibold tracking-tight text-ink">How ordering works</h2>
          <p className="mt-1 max-w-2xl text-sm text-mut">
            The same steps apply to every service. You can follow each one from your Venus workspace.
          </p>
          <OrderProcess className="mt-8" />
        </Container>
      </section>

      <Container className="py-12">
        <Card className="flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-ink">Not sure which package fits?</h2>
            <p className="mt-1 text-sm text-mut">
              Compare every package side by side, or describe your project and Venus will recommend the right scope in your quotation.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <ButtonLink to="/services/compare" variant="secondary">
              Compare packages
            </ButtonLink>
            <ButtonLink to="/pages/contact" variant="ghost">
              Ask a question
            </ButtonLink>
          </div>
        </Card>
      </Container>
    </>
  );
}

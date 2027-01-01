import { useEffect, useMemo } from "react";
import { Link, useRouter } from "@/app/router";
import { BillingBadge, PriceTag, ServiceIcon } from "@/components/commerce";
import {
  ButtonLink,
  Card,
  Container,
  EmptyState,
  ErrorState,
  LoadingBlock,
  PageHeader,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import type { Service } from "@/lib/catalog";
import { formatKES } from "@/lib/format";
import { packageColumns, serviceHref, useCatalogue } from "./data";

function NotOffered() {
  return (
    <span className="text-mut">
      <span aria-hidden="true">—</span>
      <span className="sr-only">Not offered</span>
    </span>
  );
}

/** Packages of one service, side by side on wide screens and stacked on phones. */
function SingleServiceComparison({ service }: { service: Service }) {
  const monthly = service.billingCadence === "monthly";
  if (service.packages.length === 0) {
    return (
      <EmptyState
        title="This service is priced individually"
        action={<ButtonLink to={serviceHref(service.key)}>Describe your project</ButtonLink>}
      >
        {service.title} has no fixed packages. Venus prices it in your quotation.
      </EmptyState>
    );
  }
  return (
    <>
      <div className="hidden md:block">
        <Table caption={`${service.title} packages compared`} className="min-w-0 table-fixed">
          <THead>
            <TR>
              <TH className="w-44">
                <span className="sr-only">Detail</span>
              </TH>
              {service.packages.map((pkg) => (
                <TH key={pkg.name} className="text-sm normal-case tracking-normal text-ink">
                  {pkg.name}
                </TH>
              ))}
            </TR>
          </THead>
          <TBody>
            <TR>
              <TH scope="row" className="text-mut">
                Indicative price
              </TH>
              {service.packages.map((pkg) => (
                <TD key={pkg.name}>
                  <PriceTag amount={pkg.priceKes} period={service.billingCadence} size="sm" />
                </TD>
              ))}
            </TR>
            <TR>
              <TH scope="row" className="text-mut">
                Billing
              </TH>
              {service.packages.map((pkg) => (
                <TD key={pkg.name}>{monthly ? "Every month" : "One-off project"}</TD>
              ))}
            </TR>
            <TR>
              <TH scope="row" className="text-mut">
                Scope
              </TH>
              {service.packages.map((pkg) => (
                <TD key={pkg.name} className="text-mut">
                  {pkg.description || "Confirmed in your quotation."}
                </TD>
              ))}
            </TR>
            <TR>
              <TH scope="row">
                <span className="sr-only">Choose</span>
              </TH>
              {service.packages.map((pkg) => (
                <TD key={pkg.name}>
                  <ButtonLink to={serviceHref(service.key, pkg.name)} size="sm" variant="secondary">
                    Choose {pkg.name}
                  </ButtonLink>
                </TD>
              ))}
            </TR>
          </TBody>
        </Table>
      </div>
      <ul className="grid gap-4 md:hidden">
        {service.packages.map((pkg) => (
          <li key={pkg.name}>
            <Card className="p-5">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-base font-semibold text-ink">{pkg.name}</h3>
                <PriceTag amount={pkg.priceKes} period={service.billingCadence} size="sm" />
              </div>
              <p className="mt-1 text-xs text-mut">{monthly ? "Billed every month" : "One-off project"}</p>
              <p className="mt-3 text-sm leading-relaxed text-mut">{pkg.description || "Confirmed in your quotation."}</p>
              <ButtonLink to={serviceHref(service.key, pkg.name)} size="sm" variant="secondary" className="mt-4">
                Choose {pkg.name}
              </ButtonLink>
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}

/** One table per billing type, so monthly fees never sit in a column of one-off prices. */
function ServiceGroupComparison({ title, description, services }: { title: string; description: string; services: Service[] }) {
  const columns = useMemo(() => packageColumns(services), [services]);
  if (services.length === 0) return null;
  const monthly = services[0].billingCadence === "monthly";
  const headingId = monthly ? "compare-monthly" : "compare-one-off";
  return (
    <section aria-labelledby={headingId} className="mt-10 first:mt-0">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 id={headingId} className="text-lg font-semibold tracking-tight text-ink">
          {title}
        </h2>
        {monthly ? <BillingBadge period="monthly" /> : null}
      </div>
      <p className="-mt-2 mb-4 text-sm text-mut">{description}</p>
      <div className="hidden md:block">
        <Table caption={title}>
          <THead>
            <TR>
              <TH>Service</TH>
              {columns.map((name) => (
                <TH key={name} className="text-right">
                  {name}
                </TH>
              ))}
              <TH>
                <span className="sr-only">Details</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {services.map((service) => (
              <TR key={service.key} className="align-middle">
                <TH scope="row" className="font-normal">
                  <span className="flex items-center gap-3">
                    <ServiceIcon icon={service.icon} size="sm" />
                    <span className="font-semibold text-ink">{service.title}</span>
                  </span>
                </TH>
                {columns.map((name) => {
                  const pkg = service.packages.find((entry) => entry.name === name);
                  return (
                    <TD key={name} numeric className="whitespace-nowrap">
                      {pkg ? (
                        <>
                          {formatKES(pkg.priceKes)}
                          {monthly ? <span className="text-mut"> / month</span> : null}
                        </>
                      ) : (
                        <NotOffered />
                      )}
                    </TD>
                  );
                })}
                <TD className="text-right">
                  <Link to={serviceHref(service.key)} className="whitespace-nowrap text-sm font-semibold text-link hover:underline">
                    View<span className="sr-only"> {service.title} packages</span>
                  </Link>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </div>
      <ul className="grid gap-4 md:hidden">
        {services.map((service) => (
          <li key={service.key}>
            <Card className="p-5">
              <div className="flex items-center gap-3">
                <ServiceIcon icon={service.icon} size="sm" />
                <h3 className="font-semibold text-ink">{service.title}</h3>
              </div>
              {service.packages.length > 0 ? (
                <dl className="mt-3 divide-y divide-line text-sm">
                  {service.packages.map((pkg) => (
                    <div key={pkg.name} className="flex items-baseline justify-between gap-3 py-2">
                      <dt className="text-mut">{pkg.name}</dt>
                      <dd className="font-semibold text-ink">
                        {formatKES(pkg.priceKes)}
                        {monthly ? <span className="font-normal text-mut"> / month</span> : null}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="mt-3 text-sm text-mut">Priced in your quotation.</p>
              )}
              <Link to={serviceHref(service.key)} className="mt-3 inline-block text-sm font-semibold text-link hover:underline">
                View packages<span className="sr-only"> for {service.title}</span>
              </Link>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function ComparePage() {
  const { params, navigate } = useRouter();
  const key = (params.get("service") ?? "").trim().toLowerCase();
  const { data: services, error, loading, reload } = useCatalogue();
  const service = key ? services?.find((entry) => entry.key === key) : undefined;
  const oneOff = useMemo(() => (services ?? []).filter((entry) => entry.billingCadence === "one_time"), [services]);
  const monthly = useMemo(() => (services ?? []).filter((entry) => entry.billingCadence === "monthly"), [services]);

  useEffect(() => {
    if (service) document.title = `Compare ${service.title} packages | Venus`;
  }, [service]);

  const selectService = (value: string) => {
    navigate(value ? `/services/compare?service=${encodeURIComponent(value)}` : "/services/compare", { replace: true });
  };

  return (
    <Container className="py-10 sm:py-14">
      <PageHeader
        eyebrow="Compare packages"
        title={service ? `${service.title} packages` : "Compare service packages"}
        description={
          service
            ? "Indicative prices side by side. Your approved quotation confirms the final scope and price."
            : "Indicative prices for every service in Kenyan shillings. Monthly services are listed separately because they are billed every month."
        }
        actions={
          services && services.length > 0 ? (
            <Select
              aria-label="Choose a service to compare"
              value={service ? service.key : ""}
              onChange={(event) => selectService(event.target.value)}
              className="w-full sm:w-72"
            >
              <option value="">All services</option>
              {services.map((entry) => (
                <option key={entry.key} value={entry.key}>
                  {entry.title}
                </option>
              ))}
            </Select>
          ) : undefined
        }
      />

      <div className="mt-10">
        {error && !services ? (
          <ErrorState error={error} onRetry={reload} />
        ) : loading && !services ? (
          <LoadingBlock label="Loading packages" />
        ) : !services || services.length === 0 ? (
          <EmptyState title="No services are listed right now" action={<ButtonLink to="/pages/contact">Contact Venus</ButtonLink>}>
            The catalogue is being updated. Contact Venus and we will help you directly.
          </EmptyState>
        ) : key && !service ? (
          <EmptyState
            title="We couldn't find that service"
            action={
              <ButtonLink to="/services/compare" variant="secondary">
                Compare all services
              </ButtonLink>
            }
          >
            It may have been renamed or is no longer offered online.
          </EmptyState>
        ) : service ? (
          <>
            <SingleServiceComparison service={service} />
            <p className="mt-6 text-sm">
              <Link to="/services/compare" className="font-semibold text-link hover:underline">
                Compare all services
              </Link>
            </p>
          </>
        ) : (
          <>
            <ServiceGroupComparison
              title="One-off projects"
              description="A single project price per package."
              services={oneOff}
            />
            <ServiceGroupComparison
              title="Monthly services"
              description="Prices are per month for ongoing work."
              services={monthly}
            />
          </>
        )}
      </div>

      <p className="mt-10 max-w-3xl text-sm leading-relaxed text-mut">
        All prices are indicative. Venus reviews your requirements and sends an approved quotation before any payment. After you accept
        the written quote, pay through the M-Pesa payment link Venus sends with your quote (40/40/20).
      </p>
    </Container>
  );
}

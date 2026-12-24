import { useEffect, useMemo, useState } from "react";
import { Badge, ButtonLink, Container, Eyebrow, IconArrowRight } from "@/components/ui";
import { formatKES } from "@/lib/format";
import { startingPrice, type Service } from "@/lib/catalog";
import type { ShopProduct } from "./data";
import { serviceShowcaseImage } from "./data";

type ShowcaseItem =
  | { id: string; kind: "service"; title: string; category: string; description: string; href: string; price: number | null; period: "one_time" | "monthly"; imageUrl: string }
  | { id: string; kind: "product"; title: string; category: string; description: string; brand: string | null; href: string; price: number | null; period: null; imageUrl: string };

function makeItems(services: Service[], products: ShopProduct[]): ShowcaseItem[] {
  return [
    ...services.map((service) => ({
      id: "service:" + service.key,
      kind: "service" as const,
      title: service.title,
      category: service.category || "Digital services",
      description: service.description,
      href: "/pages/digital-solutions?service=" + encodeURIComponent(service.key) + "#quote",
      price: startingPrice(service),
      period: service.billingCadence,
      imageUrl: serviceShowcaseImage(service),
    })),
    ...products.map((product) => ({
      id: "product:" + product.id,
      kind: "product" as const,
      title: product.title,
      category: product.category,
      description: product.description,
      brand: product.brand,
      href: "/shop#electronics",
      price: product.priceKes,
      period: null,
      imageUrl: product.imageUrl ?? "/assets/img/i-1280.jpg",
    })),
  ];
}

function PosterImage({ item }: { item: ShowcaseItem }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="venus-poster-image-fallback" aria-hidden="true">
        <span>VENUS</span>
        <strong>{item.title}</strong>
        <small>{item.category}</small>
      </div>
    );
  }
  return <img src={item.imageUrl} alt="" aria-hidden="true" loading="eager" decoding="async" onError={() => setFailed(true)} />;
}

export function ShowcaseHero({ services, products }: { services: Service[]; products: ShopProduct[] }) {
  const items = useMemo(() => makeItems(services, products), [services, products]);
  const [index, setIndex] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const activeIndex = items.length ? index % items.length : 0;
  const active = items[activeIndex] ?? null;

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    if (reducedMotion || items.length < 2) return;
    const timer = window.setInterval(() => setIndex((current) => (current + 1) % items.length), 7200);
    return () => window.clearInterval(timer);
  }, [items.length, reducedMotion]);

  return (
    <section className="venus-showcase-hero">
      <div className="venus-showcase-backdrop" aria-hidden="true" />
      <Container className="relative z-10 grid items-center gap-9 py-10 sm:py-14 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16 lg:py-16">
        <div className="venus-poster-stage" aria-label="Featured Venus services and products">
          <div className="venus-poster-frame">
            {active ? (
              <article key={active.id} className={"venus-poster-card" + (active.kind === "product" ? " is-product" : "")}>
                <div className="venus-poster-image">
                  <PosterImage item={active} />
                </div>
                <div className="venus-poster-scrim" aria-hidden="true" />
                <div className="venus-poster-top">
                  <span className="venus-poster-brand">VENUS <b>·</b> DIGITAL SOLUTIONS</span>
                  <span className="venus-poster-index">{String(activeIndex + 1).padStart(2, "0")} / {String(items.length).padStart(2, "0")}</span>
                </div>
                <div className="venus-poster-content">
                  <span className="venus-poster-kicker">{active.kind === "service" ? "DIGITAL SERVICE" : "VENUS SHOP · TECHNOLOGY"}</span>
                  <h2>{active.title}</h2>
                  <p>{active.kind === "service" ? active.category : [active.brand, active.category].filter(Boolean).join(" · ")}</p>
                  <div className="venus-poster-footer">
                    <span>{active.kind === "service" ? "BUILT AROUND YOUR GOALS" : "AVAILABLE BY QUOTATION"}</span>
                    <span>KENYA</span>
                  </div>
                </div>
              </article>
            ) : (
              <article className="venus-poster-card">
                <div className="venus-poster-image"><img src="/assets/img/i-1920.jpg" alt="" /></div>
                <div className="venus-poster-scrim" aria-hidden="true" />
                <div className="venus-poster-content"><span className="venus-poster-kicker">VENUS DIGITAL SOLUTIONS</span><h2>Technology that moves you forward.</h2></div>
              </article>
            )}
          </div>
          <div className="venus-poster-progress" aria-hidden="true">
            <span key={active?.id ?? "empty"} className="venus-poster-progress-fill" />
          </div>
          <div className="venus-poster-caption">
            <span>FEATURED SERVICES & PRODUCTS</span>
            <span>{items.length} SHOWCASES</span>
          </div>
        </div>

        <div className="venus-showcase-copy">
          <Eyebrow>Venus Digital Solutions · Kenya</Eyebrow>
          <h1 className="mt-4 max-w-2xl text-4xl font-bold leading-[1.04] tracking-tight text-ink sm:text-5xl xl:text-6xl">
            Build, launch and grow with Venus.
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-mut sm:text-lg">
            Websites, software, mobile apps, e-commerce, AI automation, cloud services and technology products — brought together in one digital partner.
          </p>

          {active ? (
            <div key={active.id} className="venus-showcase-detail mt-7 max-w-xl">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="accent">{active.kind === "service" ? "Featured service" : "Featured product"}</Badge>
                <Badge>{active.category}</Badge>
              </div>
              <h2 className="mt-3 text-xl font-semibold tracking-tight text-ink sm:text-2xl">{active.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-mut sm:text-base">{active.description}</p>
              <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-white/15 pt-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-mut">{active.kind === "service" ? "Starting from" : "Venus Shop pricing"}</p>
                  <p className="mt-1 text-lg font-semibold text-ink">
                    {active.price === null ? "Request a quotation" : formatKES(active.price) + (active.period === "monthly" ? " / month" : "")}
                  </p>
                </div>
                <span className="text-xs text-mut">{active.kind === "product" ? "Delivery quoted separately" : "Scope confirmed before work begins"}</span>
              </div>
            </div>
          ) : null}

          <div className="mt-7 flex flex-wrap gap-3">
            <ButtonLink to="/services" size="lg">
              Explore services <IconArrowRight size={17} />
            </ButtonLink>
            <ButtonLink to="/shop#electronics" size="lg" variant="secondary">
              Shop technology
            </ButtonLink>
          </div>
          <p className="mt-5 text-xs text-mut">The featured poster changes automatically, one card at a time. No manual carousel controls.</p>
        </div>
      </Container>
    </section>
  );
}

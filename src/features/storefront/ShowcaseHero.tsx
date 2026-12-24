import { useEffect, useMemo, useState } from "react";
import { Link } from "@/app/router";
import { ServiceIcon } from "@/components/commerce";
import { Badge, Button, ButtonLink, Container, Eyebrow, IconArrowRight } from "@/components/ui";
import { formatKES } from "@/lib/format";
import { startingPrice, type Service } from "@/lib/catalog";
import type { ShopProduct } from "./data";

type ShowcaseItem =
  | { id: string; kind: "service"; title: string; category: string; description: string; icon: string; href: string; price: number | null; period: "one_time" | "monthly" }
  | { id: string; kind: "product"; title: string; category: string; description: string; brand: string | null; href: string; price: number | null; period: null; imageUrl: string | null };

function makeItems(services: Service[], products: ShopProduct[]): ShowcaseItem[] {
  return [
    ...services.map((service) => ({
      id: `service:${service.key}`, kind: "service" as const, title: service.title,
      category: service.category || "Digital services", description: service.description,
      icon: service.icon, href: `/pages/digital-solutions?service=${encodeURIComponent(service.key)}#quote`,
      price: startingPrice(service), period: service.billingCadence,
    })),
    ...products.map((product) => ({
      id: `product:${product.id}`, kind: "product" as const, title: product.title,
      category: product.category, description: product.description, brand: product.brand,
      href: "/shop#electronics", price: product.priceKes, period: null, imageUrl: product.imageUrl,
    })),
  ];
}

export function ShowcaseHero({ services, products }: { services: Service[]; products: ShopProduct[] }) {
  const items = useMemo(() => makeItems(services, products), [services, products]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const active = items.length ? items[index % items.length] : null;
  const nextItems = items.length > 1
    ? [items[(index + 1) % items.length], items[(index + 2) % items.length]].filter((item): item is ShowcaseItem => Boolean(item))
    : [];

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    if (paused || reducedMotion || items.length < 2) return;
    const timer = window.setInterval(() => setIndex((current) => (current + 1) % items.length), 5200);
    return () => window.clearInterval(timer);
  }, [items.length, paused, reducedMotion]);

  useEffect(() => {
    if (items.length && index >= items.length) setIndex(0);
  }, [index, items.length]);

  const move = (direction: number) => {
    if (items.length) setIndex((current) => (current + direction + items.length) % items.length);
  };

  return (
    <section className="venus-showcase-hero border-b border-line" aria-label="Venus services and products"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false); }}>
      <Container className="grid gap-8 py-10 sm:py-14 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:items-center lg:gap-14">
        <div className="min-w-0">
          <div className="venus-showcase-stage">
            {active ? (
              <article key={active.id} className="venus-showcase-card">
                <div className="flex items-center justify-between gap-3">
                  <Badge>{active.kind === "service" ? "Venus service" : "Shop product"}</Badge>
                  <span className="font-mono text-xs text-white/65">{String(index + 1).padStart(2, "0")} / {String(items.length).padStart(2, "0")}</span>
                </div>
                <div className="mt-10 grid min-h-40 place-items-center rounded-2xl border border-white/10 bg-white/[0.06] p-6">
                  {active.kind === "service" ? (
                    <ServiceIcon icon={active.icon} size="lg" className="!size-20 !rounded-3xl !bg-white/10 !text-white" />
                  ) : active.imageUrl ? (
                    <img src={active.imageUrl} alt="" className="max-h-40 max-w-full rounded-xl object-contain" loading="lazy" />
                  ) : <span className="text-6xl" aria-hidden="true">✦</span>}
                </div>
                <div className="mt-6">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/55">{active.category}</p>
                  <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">{active.title}</h2>
                  <p className="mt-2 text-sm text-white/65">{active.kind === "service" ? "Scope and delivery confirmed in your quotation" : active.brand || "Electronics and technology"}</p>
                </div>
                <div className="mt-8 flex items-end justify-between gap-3 border-t border-white/10 pt-5">
                  <div>
                    <p className="text-xs text-white/55">{active.price === null ? "Pricing" : active.kind === "service" ? "Indicative starting price" : "Venus price"}</p>
                    <p className="mt-1 text-lg font-semibold text-white">{active.price === null ? "Request a quote" : formatKES(active.price)}{active.period === "monthly" ? <span className="text-sm font-normal text-white/55"> / month</span> : null}</p>
                  </div>
                  <Link to={active.href} className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-slate-100">
                    {active.kind === "service" ? "Request quote" : "Request product"}<IconArrowRight size={16} />
                  </Link>
                </div>
              </article>
            ) : (
              <div className="rounded-3xl border border-white/10 bg-slate-950 p-8 text-white"><p className="text-sm text-white/70">Explore Venus services and products.</p></div>
            )}
          </div>
          {nextItems.length ? <div className="mt-3 grid grid-cols-2 gap-3" aria-hidden="true">
            {nextItems.map((item) => <div key={item.id} className="truncate rounded-xl border border-line bg-surface/80 px-4 py-3 text-xs font-medium text-mut"><span className="mr-2 text-link">↗</span>{item.title}</div>)}
          </div> : null}
        </div>
        <div className="min-w-0 py-2">
          <Eyebrow>Venus Digital Solutions · Kenya</Eyebrow>
          <h1 className="mt-4 max-w-xl text-3xl font-bold tracking-tight text-ink sm:text-4xl lg:text-[46px] lg:leading-[1.08]">Digital services and technology products, in one place.</h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-mut sm:text-lg">{active?.description || "From websites, apps and AI automation to laptops, phones, computers and everyday electronics, explore what Venus can deliver. Send a quotation request and our team will follow up with you directly."}</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <ButtonLink to={active?.kind === "service" ? active.href : "/pages/digital-solutions#quote"}>Request a quotation<IconArrowRight size={18} /></ButtonLink>
            <ButtonLink to="/shop#electronics" variant="secondary">Browse products</ButtonLink>
          </div>
          <div className="mt-9 flex items-center justify-between gap-4 border-t border-line pt-5">
            <div className="flex items-center gap-2"><span className="size-2 rounded-full bg-ok" aria-hidden="true" /><p className="text-xs font-medium text-mut">Live catalogue · quotation-led ordering · delivery quoted separately</p></div>
            <div className="flex shrink-0 items-center gap-1">
              <Button variant="ghost" size="sm" onClick={() => move(-1)} disabled={items.length < 2} aria-label="Previous service or product">←</Button>
              <Button variant="ghost" size="sm" onClick={() => move(1)} disabled={items.length < 2} aria-label="Next service or product">→</Button>
            </div>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
            <div className="h-full rounded-full bg-link transition-[width] duration-500" style={{ width: items.length ? `${((index + 1) / items.length) * 100}%` : "0%" }} />
          </div>
          <p className="sr-only" role="status">{active ? `Showing ${active.kind}: ${active.title}` : "Catalogue loading"}</p>
        </div>
      </Container>
    </section>
  );
}

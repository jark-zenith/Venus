import { useEffect, useMemo, useState } from "react";
import { Link } from "@/app/router";
import { Badge, ButtonLink, Container, Eyebrow, IconArrowRight } from "@/components/ui";
import { formatKES } from "@/lib/format";
import { startingPrice, type Service } from "@/lib/catalog";
import type { ShopProduct } from "./data";

type ShowcaseItem =
  | { id: string; kind: "service"; title: string; category: string; description: string; href: string; price: number | null; period: "one_time" | "monthly"; imageUrl: string }
  | { id: string; kind: "product"; title: string; category: string; description: string; brand: string | null; href: string; price: number | null; period: null; imageUrl: string };

function serviceImage(service: Service): string {
  const title = service.title.toLowerCase();
  if (/mobile app/.test(title)) return "https://techver.se/services/Mobile_Application_Development/1.jpg";
  if (/e-commerce|ecommerce|payment/.test(title)) return "https://knjiznica-trzic.splet.arnes.si/files/2024/09/Phones-1.jpg";
  if (/ui\/ux|user experience|interface/.test(title)) return "https://techver.se/services/Mobile_Application_Development/1.jpg";
  if (/brand|logo/.test(title)) return "https://resources.easystore.co/website/images/industry/XAUc7276GnkIsktFnOhAz05XRgutbQS6QjR6wLyH.jpg";
  if (/marketing|seo/.test(title)) return "https://www.hubsterdam.com/hubfs/AI-Generated%20Media/Images/Modern%20Workspace%20with%20Digital%20Devices%20and%20Analytics%20Display-1.png";
  if (/cloud|devops|cybersecurity|security|network|it support/.test(title)) return "https://www.ihelpu.tech/web/image/1816-b1a273e9/servers.png";
  if (/ai|chatbot|automation/.test(title)) return "https://cdn.prod.website-files.com/639afcf2937733fbc94acc76/6678f125b436624c779d36d3_0_skiY2cZvvaQ91Nay.png";
  if (/dashboard|web app/.test(title)) return "https://www.hubsterdam.com/hubfs/AI-Generated%20Media/Images/Modern%20Workspace%20with%20Digital%20Devices%20and%20Analytics%20Display-1.png";
  return "https://cdn.prod.website-files.com/639afcf2937733fbc94acc76/6678f125b436624c779d36d3_0_skiY2cZvvaQ91Nay.png";
}

function makeItems(services: Service[], products: ShopProduct[]): ShowcaseItem[] {
  return [
    ...services.map((service) => ({
      id: `service:${service.key}`,
      kind: "service" as const,
      title: service.title,
      category: service.category || "Digital services",
      description: service.description,
      href: `/pages/digital-solutions?service=${encodeURIComponent(service.key)}#quote`,
      price: startingPrice(service),
      period: service.billingCadence,
      imageUrl: serviceImage(service),
    })),
    ...products.map((product) => ({
      id: `product:${product.id}`,
      kind: "product" as const,
      title: product.title,
      category: product.category,
      description: product.description,
      brand: product.brand,
      href: "/shop#electronics",
      price: product.priceKes,
      period: null,
      imageUrl: product.imageUrl ?? "https://knjiznica-trzic.splet.arnes.si/files/2024/09/Phones-1.jpg",
    })),
  ];
}

function MovingLane({ items, reverse = false }: { items: ShowcaseItem[]; reverse?: boolean }) {
  if (!items.length) return null;
  const repeated = [...items, ...items];
  return (
    <div className="venus-showcase-lane" aria-hidden="true">
      <div className={`venus-showcase-track${reverse ? " venus-showcase-track-reverse" : ""}`}>
        {repeated.map((item, index) => (
          <article className="venus-showcase-tile" key={`${item.id}-${index}`}>
            <div className="venus-showcase-tile-image">
              <img src={item.imageUrl} alt="" loading="lazy" decoding="async" />
              <span>{item.kind === "service" ? "SERVICE" : "VENUS SHOP"}</span>
            </div>
            <p>{item.title}</p>
          </article>
        ))}
      </div>
    </div>
  );
}

export function ShowcaseHero({ services, products }: { services: Service[]; products: ShopProduct[] }) {
  const items = useMemo(() => makeItems(services, products), [services, products]);
  const [index, setIndex] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const active = items.length ? items[index % items.length] : null;
  const upperLane = useMemo(() => items.filter((_, itemIndex) => itemIndex % 2 === 0), [items]);
  const lowerLane = useMemo(() => items.filter((_, itemIndex) => itemIndex % 2 === 1), [items]);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    if (reducedMotion || items.length < 2) return;
    const timer = window.setInterval(() => setIndex((current) => (current + 1) % items.length), 4600);
    return () => window.clearInterval(timer);
  }, [items.length, reducedMotion]);

  useEffect(() => {
    if (items.length && index >= items.length) setIndex(0);
  }, [index, items.length]);

  return (
    <section className="venus-showcase-hero" aria-label="Venus services and products showcase">
      <div className="venus-showcase-backdrop" aria-hidden="true" />
      <Container className="relative z-10 grid gap-8 py-10 sm:py-14 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,.88fr)] lg:items-center lg:gap-12">
        <div className="venus-showcase-visual" aria-label="Moving showcase of Venus services and products">
          <div className="venus-showcase-visual-heading">
            <span>THE VENUS COLLECTION</span>
            <span>{items.length ? `${String(items.length).padStart(2, "0")} SHOWCASES` : "EXPLORE VENUS"}</span>
          </div>
          <div className="venus-showcase-marquee">
            <MovingLane items={upperLane.length ? upperLane : items} />
            <MovingLane items={lowerLane.length ? lowerLane : items} reverse />
          </div>
          <div className="venus-showcase-visual-foot">
            <span>Digital solutions</span><span>Technology products</span><span>Built around your needs</span>
          </div>
        </div>

        <div className="venus-showcase-copy" aria-live="polite">
          <Eyebrow>Venus Digital Solutions · Kenya</Eyebrow>
          <h1 className="mt-4 max-w-xl text-3xl font-bold tracking-tight text-white sm:text-4xl lg:text-[46px] lg:leading-[1.08]">
            Technology, creativity and digital growth—together.
          </h1>
          <p className="mt-4 text-sm font-semibold uppercase tracking-[0.16em] text-sky-200">
            {active ? active.kind === "service" ? "Featured Venus service" : "Featured shop product" : "Explore Venus"}
          </p>
          <div key={active?.id ?? "empty"} className="venus-showcase-detail">
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              {active?.title ?? "Discover what Venus can build and supply"}
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/75 sm:text-base">
              {active?.description ?? "Explore our digital services and technology products. Our team will help you confirm the right solution."}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Badge>{active?.category ?? "Digital solutions and products"}</Badge>
              {active?.kind === "product" && active.brand ? <span className="text-sm text-white/65">{active.brand}</span> : null}
            </div>
            <div className="mt-7 flex items-end justify-between gap-4 border-t border-white/20 pt-5">
              <div>
                <p className="text-xs text-white/60">{active?.price === null || !active ? "Pricing" : active.kind === "service" ? "Indicative starting price" : "Current product price"}</p>
                <p className="mt-1 text-lg font-semibold text-white">
                  {!active || active.price === null ? "Request a quotation" : formatKES(active.price)}
                  {active?.period === "monthly" ? <span className="text-sm font-normal text-white/65"> / month</span> : null}
                </p>
              </div>
              <span className="font-mono text-xs text-white/65">{items.length ? `${String(index + 1).padStart(2, "0")} / ${String(items.length).padStart(2, "0")}` : "VENUS"}</span>
            </div>
          </div>
          <div className="mt-7 flex flex-wrap gap-3">
            <ButtonLink to={active?.kind === "service" ? active.href : "/pages/digital-solutions#quote"}>
              Request a quotation <IconArrowRight size={18} />
            </ButtonLink>
            <ButtonLink to="/shop#electronics" variant="secondary">Explore products</ButtonLink>
          </div>
          <p className="mt-6 text-xs leading-relaxed text-white/60">
            All product prices and supplier availability are confirmed with Venus before an order is finalised. Delivery is quoted separately.
          </p>
        </div>
      </Container>
    </section>
  );
}

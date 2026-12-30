import { useEffect, useMemo, useState } from "react";
import { Badge, ButtonLink, Container, Eyebrow, IconArrowRight } from "@/components/ui";
import { formatKES } from "@/lib/format";
import { startingPrice, type Service } from "@/lib/catalog";
import type { MovieListing, ShopProduct } from "./data";
import { serviceHref, serviceShowcaseImage } from "./data";
import { getSupabase } from "@/lib/supabase";

type ShowcaseItem = {
  id: string; kind: "experience" | "service" | "product" | "movie";
  title: string; category: string; description: string; href: string; cta: string;
  price: number | null; period: "one_time" | "monthly" | null; brand: string | null; imageUrl: string;
  mediaType?: "image" | "video" | "poster"; posterUrl?: string | null; durationSeconds?: number; sponsored?: boolean; sponsorName?: string | null;
};

type ManagedShowcaseRow = {
  id: string; title: string; category: string; description: string; destination_url: string; cta_label: string;
  media_type: "image" | "video" | "poster"; media_path: string | null; poster_path: string | null;
  duration_seconds: number; is_sponsored: boolean; sponsor_name: string | null;
};

function makeItems(services: Service[], products: ShopProduct[], featuredMovie: MovieListing | null): ShowcaseItem[] {
  const experience: ShowcaseItem = {
    id: "venus-3d-city", kind: "experience", title: "Explore Nairobi in 3D. Host from Venus Tower.",
    category: "3D NAIROBI · VIRTUAL CITY",
    description: "Discover the Venus Tower and its virtual spaces, then create a private Host Meeting room and invite your guests.",
    href: "/host-meeting", cta: "Explore the 3D experience", price: null, period: null, brand: null,
    imageUrl: "/assets/img/a-1920.jpg",
  };
  const serviceItems = services.map((service) => ({
    id: "service:" + service.key, kind: "service" as const, title: service.title,
    category: service.category || "Digital services", description: service.description,
    href: serviceHref(service.key), cta: "Explore this service", price: startingPrice(service),
    period: service.billingCadence, brand: null, imageUrl: serviceShowcaseImage(service),
  }));
  const productItems = products.map((product) => ({
    id: "product:" + product.id, kind: "product" as const, title: product.title,
    category: product.category, description: product.description || "Request this product from Venus and confirm current availability.",
    href: "/shop#electronics", cta: "View in the shop", price: product.priceKes, period: null,
    brand: product.brand, imageUrl: product.imageUrl || "/assets/img/i-1280.jpg",
  }));
  const movie: ShowcaseItem = {
    id: "venus-movie-shop", kind: "movie",
    title: featuredMovie ? "Discover " + featuredMovie.title : "Discover the Venus Movie Shop.",
    category: "VENUS MOVIE SHOP",
    description: "Browse the Movie Shop catalogue and send an enquiry so Venus can confirm availability and current pricing.",
    href: "/shop", cta: "Visit the Movie Shop", price: featuredMovie?.priceKes ?? null,
    period: null, brand: null, imageUrl: featuredMovie?.posterUrl || "/assets/img/j-1920.jpg",
  };
  return [experience, ...serviceItems, ...productItems, movie];
}

function PosterImage({ item }: { item: ShowcaseItem }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [item.imageUrl]);
  if (failed) return <div className="venus-poster-image-fallback" aria-hidden="true"><span>VENUS</span><strong>{item.title}</strong><small>{item.category}</small></div>;
  if (item.mediaType === "video") return <video src={item.imageUrl} poster={item.posterUrl ?? undefined} muted autoPlay loop playsInline aria-hidden="true" onError={() => setFailed(true)} />;
  return <img src={item.imageUrl} alt="" aria-hidden="true" loading="eager" decoding="async" onError={() => setFailed(true)} />;
}

export function ShowcaseHero({ services, products, featuredMovie }: {
  services: Service[]; products: ShopProduct[]; featuredMovie: MovieListing | null;
}) {
  const defaults = useMemo(() => makeItems(services, products, featuredMovie), [services, products, featuredMovie]);
  const [managedItems, setManagedItems] = useState<ShowcaseItem[] | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const client = await getSupabase();
        const { data, error } = await client.from("hero_showcase_items").select("*").eq("is_active", true).order("display_order", { ascending: true });
        if (error) throw error;
        if (!alive) return;
        const rows = data as ManagedShowcaseRow[];
        const mapped = rows.map((row): ShowcaseItem => ({
          id: row.id, kind: "experience", title: row.title, category: row.category, description: row.description,
          href: row.destination_url, cta: row.cta_label, price: null, period: null, brand: null,
          imageUrl: row.media_path
            ? client.storage.from("hero-showcase").getPublicUrl(row.media_path).data.publicUrl
            : row.poster_path
              ? client.storage.from("hero-showcase").getPublicUrl(row.poster_path).data.publicUrl
              : "/assets/img/a-1920.jpg",
          mediaType: row.media_type,
          posterUrl: row.poster_path ? client.storage.from("hero-showcase").getPublicUrl(row.poster_path).data.publicUrl : null,
          durationSeconds: row.duration_seconds,
          sponsored: row.is_sponsored, sponsorName: row.sponsor_name,
        }));
        setManagedItems(mapped);
      } catch {
        // Keep the live catalogue fallback available if the showcase service is temporarily unavailable.
      }
    })();
    return () => { alive = false; };
  }, []);
  const items = managedItems !== null ? [...managedItems, ...defaults.filter((item) => item.kind === "service" || item.kind === "product")] : defaults;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [interacting, setInteracting] = useState(false);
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
    if (paused || interacting || reducedMotion || items.length < 2) return;
    const timer = window.setTimeout(() => setIndex((current) => (current + 1) % items.length), Math.max(3, active?.durationSeconds ?? 5) * 1000);
    return () => window.clearTimeout(timer);
  }, [items.length, active?.durationSeconds, activeIndex, paused, interacting, reducedMotion]);

  return (
    <section className="venus-showcase-hero" aria-label="Venus services, products and experiences"
      onMouseEnter={() => setInteracting(true)} onMouseLeave={() => setInteracting(false)}
      onFocusCapture={() => setInteracting(true)}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setInteracting(false); }}>
      <div className="venus-showcase-backdrop" aria-hidden="true" />
      <Container className="relative z-10 grid items-center gap-9 py-10 sm:py-14 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16 lg:py-16">
        <div className="venus-poster-stage" aria-label="Featured Venus services and products">
          <div className="venus-poster-frame">
            {active ? <article key={active.id} className={"venus-poster-card" + (active.kind === "product" ? " is-product" : "")}>
              <div className="venus-poster-image"><PosterImage item={active} /></div>
              <div className="venus-poster-scrim" aria-hidden="true" />
              <div className="venus-poster-top"><span className="venus-poster-brand">VENUS <b>·</b> DIGITAL SOLUTIONS</span></div>
              <div className="venus-poster-content">
                <span className="venus-poster-kicker">{active.category}</span><h2>{active.title}</h2>
                <p>{active.kind === "product" ? [active.brand, active.category].filter(Boolean).join(" · ") : active.kind === "service" ? "Digital service" : active.kind === "experience" ? "Virtual city · Host Meeting" : "Movies and entertainment"}</p>
                <div className="venus-poster-footer"><span>{active.kind === "service" ? "BUILT AROUND YOUR GOALS" : active.kind === "product" ? "AVAILABLE BY QUOTATION" : active.kind === "experience" ? "YOUR VIRTUAL VENUE" : "VENUS MOVIE SHOP"}</span><span>KENYA</span></div>
              </div>
            </article> : <article className="venus-poster-card"><div className="venus-poster-image"><img src="/assets/img/i-1920.jpg" alt="" /></div><div className="venus-poster-scrim" aria-hidden="true" /><div className="venus-poster-content"><span className="venus-poster-kicker">VENUS DIGITAL SOLUTIONS</span><h2>Technology that moves you forward.</h2></div></article>}
          </div>
          <div className="venus-poster-caption"><span>THE VENUS COLLECTION</span></div>
          <div className="venus-poster-controls" aria-label="Slideshow controls">
            <button type="button" onClick={() => setPaused((value) => !value)} aria-pressed={paused}>{paused ? "Play" : "Pause"}</button>
          </div>
        </div>
        <div className="venus-showcase-copy">
          <Eyebrow>Venus Digital Solutions · Kenya</Eyebrow>
          <h1 className="mt-4 max-w-2xl text-4xl font-bold leading-[1.04] tracking-tight text-ink sm:text-5xl xl:text-6xl">Build, launch and grow with Venus.</h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-mut sm:text-lg">Websites, software, mobile apps, e-commerce, AI automation, cloud services, technology products and immersive 3D experiences — brought together in one digital partner.</p>
          {active ? <div key={active.id} className="venus-showcase-detail mt-7 max-w-xl">
            <div className="flex flex-wrap items-center gap-2"><Badge tone="accent">{active.kind === "service" ? "Featured service" : active.kind === "product" ? "Featured product" : active.kind === "experience" ? "Featured experience" : "Movie Shop"}</Badge><Badge>{active.category}</Badge>{active.sponsored ? <Badge tone="accent">Sponsored · {active.sponsorName || "Partner"}</Badge> : null}</div>
            <h2 className="mt-3 text-xl font-semibold tracking-tight text-ink sm:text-2xl">{active.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-mut sm:text-base">{active.description}</p>
            <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-white/15 pt-4"><div>
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-mut">{active.kind === "service" ? "Starting from" : active.kind === "product" ? "Venus Shop pricing" : "Explore"}</p>
              <p className="mt-1 text-lg font-semibold text-ink">{active.price === null ? "Request a quotation" : formatKES(active.price) + (active.period === "monthly" ? " / month" : "")}</p>
            </div><span className="text-xs text-mut">{active.kind === "product" ? "Delivery quoted separately" : active.kind === "service" ? "Scope confirmed before work begins" : "Discover more with Venus"}</span></div>
            <div className="mt-5"><ButtonLink to={active.href} size="lg">{active.cta} <IconArrowRight size={17} /></ButtonLink></div>
          </div> : null}
          <div className="mt-7 flex flex-wrap gap-3"><ButtonLink to="/workspace/job-submit" size="lg">Post a job <IconArrowRight size={17} /></ButtonLink><ButtonLink to="/services" size="lg" variant="secondary">Explore all services</ButtonLink><ButtonLink to="/shop#electronics" size="lg" variant="secondary">Shop technology</ButtonLink></div>
          <p className="mt-5 text-xs text-mut">One featured item at a time · Managed by the Venus team.</p>
        </div>
      </Container>
    </section>
  );
}

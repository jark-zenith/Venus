import { useMemo, useState } from "react";
import { ShopProductCatalogue } from "./ShopProductCatalogue";
import { Link } from "@/app/router";
import {
  Alert,
  Badge,
  ButtonLink,
  Card,
  Container,
  ErrorState,
  Eyebrow,
  IconArrowRight,
  IconCart,
  IconFilm,
  IconLayers,
  Skeleton,
} from "@/components/ui";
import { useCart } from "@/lib/cart";
import { startingPrice } from "@/lib/catalog";
import { formatKES } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { fetchMoviePreview, useCatalogue, type MovieListing } from "./data";

function movieMeta(listing: MovieListing): string {
  return [
    listing.releaseYear,
    listing.ageRating,
    listing.productType === "season" && listing.episodeCount ? `${listing.episodeCount} episodes` : null,
    listing.productType === "movie" && listing.runtimeMinutes ? `${listing.runtimeMinutes} min` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Movie Shop preview; purchases use the dedicated M-Pesa email-delivery flow. */
function MovieCard({ listing }: { listing: MovieListing }) {
  const meta = movieMeta(listing);
  const [posterFailed, setPosterFailed] = useState(false);
  const showPoster = Boolean(listing.posterUrl) && !posterFailed;
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface">
      {showPoster ? (
        <img
          src={listing.posterUrl ?? undefined}
          alt={`${listing.title} poster`}
          loading="lazy"
          decoding="async"
          className="aspect-[2/3] w-full bg-card object-contain"
          onError={() => setPosterFailed(true)}
        />
      ) : (
        <div aria-hidden="true" className="grid aspect-[2/3] w-full place-items-center bg-card text-mut">
          <IconFilm size={36} />
        </div>
      )}
      <div className="flex flex-1 flex-col gap-1.5 p-3.5">
        <div className="flex flex-wrap gap-1">
          <Badge>{listing.productType === "season" ? "Season" : "Movie"}</Badge>
        </div>
        <h3 className="text-sm font-semibold leading-snug text-ink">{listing.title}</h3>
        {meta ? <p className="text-xs text-mut">{meta}</p> : null}
        {listing.genres.length > 0 ? <p className="text-xs text-mut">{listing.genres.slice(0, 3).join(" · ")}</p> : null}
        <p className="mt-auto pt-2 text-sm font-semibold text-ink">{formatKES(listing.priceKes)}</p>
        <Link to="/movie-shop" className="mt-2 inline-flex min-h-10 items-center justify-center rounded-xl bg-acc-strong px-4 py-2 text-sm font-semibold text-on-acc hover:opacity-90">Buy with M-Pesa</Link>
      </div>
    </article>
  );
}

function MoviePreview() {
  const { data, error, loading, reload } = useAsync(() => fetchMoviePreview(6), []);
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) {
    return (
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6" aria-busy="true" aria-label="Loading Movie Shop titles">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="aspect-[2/3] w-full rounded-2xl" />
        ))}
      </div>
    );
  }
  if (!data || data.listings.length === 0) {
    return <p className="text-sm text-mut">No titles are listed yet. Please check back soon.</p>;
  }
  return (
    <>
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {data.listings.map((listing) => (
          <li key={listing.id}>
            <MovieCard listing={listing} />
          </li>
        ))}
      </ul>
      {data.total > data.listings.length ? (
        <p className="mt-5 text-sm text-mut">
          Showing {data.listings.length} of {data.total} listings.{" "}
          <Link to="/movie-shop" className="font-semibold text-link hover:underline">
            See them all in the Movie Shop
          </Link>
        </p>
      ) : null}
    </>
  );
}

export default function ShopPage() {
  const basket = useCart();
  const { data: services } = useCatalogue();
  const summary = useMemo(() => {
    if (!services || services.length === 0) return null;
    const oneOffPrices = services
      .filter((service) => service.billingCadence === "one_time")
      .map((service) => startingPrice(service))
      .filter((price): price is number => price !== null);
    return {
      count: services.length,
      from: oneOffPrices.length ? Math.min(...oneOffPrices) : null,
    };
  }, [services]);

  return (
    <>
      <section className="border-b border-line bg-card/60">
        <Container className="py-12 sm:py-16">
          <Eyebrow>Shop</Eyebrow>
          <h1 className="mt-3 max-w-3xl text-3xl font-bold tracking-tight text-ink sm:text-[40px] sm:leading-[1.1]">Shop Venus</h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-mut sm:text-[17px]">
            Request digital services, browse electronics and buy Movie Shop titles with M-Pesa. Service and product quotation requests are tracked in your cart.
          </p>
        </Container>
      </section>

      <Container className="py-10 sm:py-12">
        {basket.length > 0 ? (
          <Alert
            tone="info"
            title={`You have ${basket.length} ${basket.length === 1 ? "service" : "services"} in your request basket`}
            className="mb-8"
            action={
              <ButtonLink to="/cart" size="sm">
                <IconCart size={16} />
                Review basket
              </ButtonLink>
            }
          >
            Submit it when you are ready. Nothing is charged until Venus sends an approved quotation.
          </Alert>
        ) : null}

        <div className="grid gap-5 md:grid-cols-2">
          <Card className="flex flex-col p-6 sm:p-8">
            <span aria-hidden="true" className="grid size-12 place-items-center rounded-2xl bg-acc-soft text-link">
              <IconLayers size={22} />
            </span>
            <h2 className="mt-5 text-xl font-semibold tracking-tight text-ink">Digital services</h2>
            <p className="mt-2 flex-1 text-sm leading-relaxed text-mut">
              Websites, apps, online shops, design, automation and marketing. Choose a package, describe what you need, and receive a written
              quotation. Venus will confirm payment instructions directly after you approve the quote.
            </p>
            {summary ? (
              <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl border border-line bg-card px-4 py-3">
                  <dt className="text-xs text-mut">Services listed</dt>
                  <dd className="mt-0.5 font-semibold text-ink">{summary.count}</dd>
                </div>
                {summary.from !== null ? (
                  <div className="rounded-xl border border-line bg-card px-4 py-3">
                    <dt className="text-xs text-mut">One-off packages from</dt>
                    <dd className="mt-0.5 font-semibold text-ink">{formatKES(summary.from)}</dd>
                  </div>
                ) : null}
              </dl>
            ) : null}
            <div className="mt-6 flex flex-wrap gap-3">
              <ButtonLink to="/services">
                Browse services
                <IconArrowRight size={18} />
              </ButtonLink>
              <ButtonLink to="/services/compare" variant="secondary">
                Compare packages
              </ButtonLink>
            </div>
          </Card>

          <Card className="flex flex-col p-6 sm:p-8">
            <span aria-hidden="true" className="grid size-12 place-items-center rounded-2xl bg-card text-ink">
              <IconFilm size={22} />
            </span>
            <h2 className="mt-5 text-xl font-semibold tracking-tight text-ink">Movie Shop</h2>
            <p className="mt-2 flex-1 text-sm leading-relaxed text-mut">
              Every published title is KSh 30. Enter your delivery email and M-Pesa number, approve the STK prompt, and receive the movie by email after payment is confirmed.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <ButtonLink to="/movie-shop" variant="secondary">
                Open the Movie Shop
                <IconArrowRight size={18} />
              </ButtonLink>
            </div>
          </Card>
        </div>

        <ShopProductCatalogue />

        <section aria-labelledby="movie-preview" className="mt-14">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="movie-preview" className="text-lg font-semibold tracking-tight text-ink">
                From the Movie Shop
              </h2>
              <p className="mt-1 text-sm text-mut">Recently listed titles. Buy securely with M-Pesa for KSh 30 each.</p>
            </div>
            <Link to="/movie-shop" className="text-sm font-semibold text-link hover:underline">
              Visit the Movie Shop
            </Link>
          </div>
          <MoviePreview />
        </section>

        <p className="mt-14 text-sm text-mut">
          Questions about an order?{" "}
          <Link to="/pages/contact" className="font-semibold text-link hover:underline">
            Contact Venus
          </Link>{" "}
          or read the{" "}
          <Link to="/legal/refunds" className="font-semibold text-link hover:underline">
            refund policy
          </Link>
          .
        </p>
      </Container>
    </>
  );
}

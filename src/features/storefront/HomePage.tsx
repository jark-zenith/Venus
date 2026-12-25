import { useAsync } from "@/lib/useAsync";
import { fetchMoviePreview, useCatalogue, useShopProducts } from "./data";
import { ShowcaseHero } from "./ShowcaseHero";

export default function HomePage() {
  const { data: services } = useCatalogue();
  const { data: products } = useShopProducts();
  const { data: moviePreview } = useAsync(() => fetchMoviePreview(1), []);

  return <ShowcaseHero services={services ?? []} products={products ?? []} featuredMovie={moviePreview?.listings[0] ?? null} />;
}

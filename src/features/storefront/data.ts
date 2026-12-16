import { fetchActiveServices, type Service } from "@/lib/catalog";
import { toUserError } from "@/lib/errors";
import { getSupabase } from "@/lib/supabase";
import { useAsync } from "@/lib/useAsync";

/**
 * Storefront data helpers. The catalogue is read live from
 * public.service_catalog (anon-readable for active rows) and kept in memory
 * for a few minutes so moving between storefront pages does not refetch it.
 */

const CATALOGUE_TTL_MS = 5 * 60 * 1000;
let catalogueCache: { loadedAt: number; promise: Promise<Service[]> } | null = null;

export function loadCatalogue(): Promise<Service[]> {
  if (catalogueCache && Date.now() - catalogueCache.loadedAt < CATALOGUE_TTL_MS) return catalogueCache.promise;
  const promise = fetchActiveServices();
  catalogueCache = { loadedAt: Date.now(), promise };
  promise.catch(() => {
    if (catalogueCache?.promise === promise) catalogueCache = null;
  });
  return promise;
}

export function useCatalogue() {
  return useAsync(loadCatalogue, []);
}

export interface ServiceGroup {
  category: string | null;
  services: Service[];
}

/**
 * Group services by catalogue category, keeping catalogue order. When every
 * category holds a single service, headings would only repeat the card
 * labels, so the list is returned as one ungrouped section.
 */
export function groupByCategory(services: readonly Service[]): ServiceGroup[] {
  const groups = new Map<string, Service[]>();
  for (const service of services) {
    const key = service.category.trim() || "Other services";
    const list = groups.get(key) ?? [];
    list.push(service);
    groups.set(key, list);
  }
  if ([...groups.values()].every((list) => list.length === 1)) return [{ category: null, services: [...services] }];
  return [...groups.entries()].map(([category, list]) => ({ category, services: list }));
}

/** Package names across services, in the order they first appear (Core, Growth, Advanced…). */
export function packageColumns(services: readonly Service[]): string[] {
  const names: string[] = [];
  for (const service of services) {
    for (const pkg of service.packages) if (!names.includes(pkg.name)) names.push(pkg.name);
  }
  return names;
}

export function categoriesOf(services: readonly Service[]): string[] {
  return [...new Set(services.map((service) => service.category.trim()).filter(Boolean))];
}

export function matchesSearch(service: Service, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [service.title, service.description, service.category, ...service.packages.flatMap((pkg) => [pkg.name, pkg.description])]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

// ---------------------------------------------------------------------------
// Order confirmation: the requests created for one order (customer's own rows
// via the existing "Owner and admins read quotes" policy). Internal admin
// notes are never selected.
// ---------------------------------------------------------------------------

export interface OrderItemRow {
  id: string;
  service: string;
  package_name: string | null;
  package_price_kes: number | null;
  billing_period: "one_time" | "monthly" | null;
  timeline: string | null;
  status: string;
  created_at: string;
}

export async function fetchOrderItems(orderId: string): Promise<OrderItemRow[]> {
  const client = await getSupabase();
  const { data, error } = await client
    .from("quote_requests")
    .select("id,service,package_name,package_price_kes,billing_period,timeline,status,created_at")
    .eq("order_id", orderId)
    .order("created_at", { ascending: true });
  if (error) throw toUserError(error, "The services in this order could not be loaded.");
  return (data ?? []) as OrderItemRow[];
}

/** Company name from the signed-in client's own profile, used only to prefill checkout. */
export async function fetchOwnCompanyName(userId: string): Promise<string> {
  try {
    const client = await getSupabase();
    const { data } = await client.from("client_profiles").select("company_name").eq("user_id", userId).maybeSingle();
    const value = (data as { company_name?: unknown } | null)?.company_name;
    return typeof value === "string" ? value : "";
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------------
// Movie Shop preview (read-only). Published listings are public under the
// existing "Public read published movie shop products" policy. Purchases stay
// on the /movie-shop page, which keeps its rights and payment safeguards.
// ---------------------------------------------------------------------------

export interface MovieListing {
  id: string;
  title: string;
  productType: "movie" | "season";
  releaseYear: number | null;
  genres: string[];
  ageRating: string | null;
  runtimeMinutes: number | null;
  episodeCount: number | null;
  priceKes: number;
  isTestOnly: boolean;
  /** Same rule the Movie Shop page uses before it shows any checkout control. */
  purchaseOpen: boolean;
  posterUrl: string | null;
}

export async function fetchMoviePreview(limit = 6): Promise<{ listings: MovieListing[]; total: number }> {
  const client = await getSupabase();
  const { data, error, count } = await client
    .from("movie_shop_products")
    .select("id,title,product_type,release_year,genres,age_rating,runtime_minutes,episode_count,price_kes,is_test_only,rights_confirmed,poster_path", {
      count: "exact",
    })
    .eq("is_published", true)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw toUserError(error, "The Movie Shop catalogue could not be loaded.");
  const listings = (data ?? []).map((row) => {
    const value = row as Record<string, unknown>;
    const posterPath = typeof value.poster_path === "string" && value.poster_path ? value.poster_path : null;
    return {
      id: String(value.id),
      title: String(value.title ?? ""),
      productType: value.product_type === "season" ? "season" : "movie",
      releaseYear: typeof value.release_year === "number" ? value.release_year : null,
      genres: Array.isArray(value.genres) ? value.genres.filter((genre): genre is string => typeof genre === "string") : [],
      ageRating: typeof value.age_rating === "string" && value.age_rating ? value.age_rating : null,
      runtimeMinutes: typeof value.runtime_minutes === "number" ? value.runtime_minutes : null,
      episodeCount: typeof value.episode_count === "number" ? value.episode_count : null,
      priceKes: Number(value.price_kes ?? 0),
      isTestOnly: value.is_test_only === true,
      purchaseOpen: value.rights_confirmed === true && value.is_test_only !== true,
      posterUrl: posterPath ? client.storage.from("movie-posters").getPublicUrl(posterPath).data.publicUrl : null,
    } satisfies MovieListing;
  });
  return { listings, total: count ?? listings.length };
}

/** Link to a service's package page, optionally preselecting a package. */
export function serviceHref(key: string, packageName?: string | null): string {
  const params = new URLSearchParams({ service: key });
  if (packageName) params.set("package", packageName);
  return `/services/detail?${params.toString()}`;
}

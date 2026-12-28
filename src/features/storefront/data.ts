import { fetchActiveServices, type Service } from "@/lib/catalog";
import { toUserError } from "@/lib/errors";
import { getSupabase } from "@/lib/supabase";
import { useAsync } from "@/lib/useAsync";
import { getCachedPublicData } from "@/lib/public-cache";

/**
 * Storefront data helpers. The catalogue is read live from
 * public.service_catalog (anon-readable for active rows) and kept in memory
 * for a few minutes so moving between storefront pages does not refetch it.
 */

const PUBLIC_CATALOGUE_TTL_MS = 60 * 1000;

export function loadCatalogue(): Promise<Service[]> {
  return getCachedPublicData("service-catalog:active", fetchActiveServices, PUBLIC_CATALOGUE_TTL_MS);
}

export function useCatalogue() {
  return useAsync(loadCatalogue, []);
}

export interface ShopProduct {
  id: string;
  slug: string;
  title: string;
  category: string;
  brand: string | null;
  model: string | null;
  description: string;
  specifications: string[];
  condition: "new" | "refurbished" | "used" | "confirm";
  imageUrl: string | null;
  priceKes: number | null;
  availabilityNote: string;
}


function productImageFor(row: { image_url: string | null }): string | null {
  return typeof row.image_url === "string" && /^https?:\/\//i.test(row.image_url) ? row.image_url : null;
}

export function serviceShowcaseImage(service: Pick<Service, "title" | "category">): string {
  const value = (service.title + " " + service.category).toLowerCase();
  if (/mobile|app/.test(value)) return "/assets/img/c-1280.jpg";
  if (/e-commerce|ecommerce|payment|commerce/.test(value)) return "/assets/img/a-1280.jpg";
  if (/ui|ux|brand|logo|design/.test(value)) return "/assets/img/b-1280.jpg";
  if (/marketing|seo/.test(value)) return "/assets/img/i-1280.jpg";
  if (/cloud|devops|cybersecurity|security|network|it support/.test(value)) return "/assets/img/j-1280.jpg";
  if (/ai|chatbot|automation/.test(value)) return "/assets/img/g-1280.jpg";
  if (/dashboard|web app|website|development/.test(value)) return "/assets/img/i-1280.jpg";
  return "/assets/img/a-1280.jpg";
}

export async function fetchShopProducts(limit = 60): Promise<ShopProduct[]> {
  return getCachedPublicData(`shop-products:published:${limit}`, async () => {
    const client = await getSupabase();
    const { data, error } = await client
      .from("shop_products")
      .select("id,slug,title,category,brand,model,description,specifications,condition,image_url,venus_price_kes,availability_note")
      .eq("is_published", true)
      .order("sort_order", { ascending: true })
      .limit(limit);
    if (error) throw toUserError(error, "The Venus electronics catalogue could not be loaded.");
    return (data ?? []).map((row) => ({
      id: String(row.id),
      slug: String(row.slug),
      title: String(row.title),
      category: String(row.category),
      brand: typeof row.brand === "string" ? row.brand : null,
      model: typeof row.model === "string" ? row.model : null,
      description: String(row.description ?? ""),
      specifications: Array.isArray(row.specifications) ? row.specifications.filter((value): value is string => typeof value === "string") : [],
      condition: row.condition === "new" || row.condition === "refurbished" || row.condition === "used" ? row.condition : "confirm",
      imageUrl: productImageFor(row),
      priceKes: typeof row.venus_price_kes === "number" ? row.venus_price_kes : null,
      availabilityNote: String(row.availability_note ?? "Availability is confirmed with the supplier after you request a quotation."),
    }));
  }, PUBLIC_CATALOGUE_TTL_MS);
}

export function useShopProducts() {
  return useAsync(fetchShopProducts, []);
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
// Movie Shop preview is read-only; purchases are completed on /movie-shop with M-Pesa.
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
  posterUrl: string | null;
}

export async function fetchMoviePreview(limit = 6): Promise<{ listings: MovieListing[]; total: number }> {
  return getCachedPublicData(`movie-preview:published:${limit}`, async () => {
    const client = await getSupabase();
    const { data, error, count } = await client
      .from("movie_shop_products")
      .select("id,title,product_type,release_year,genres,age_rating,runtime_minutes,episode_count,price_kes,poster_path", {
        count: "exact",
      })
      .eq("is_published", true)
      .eq("is_test_only", false)
      .eq("rights_confirmed", true)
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
      posterUrl: posterPath ? client.storage.from("movie-posters").getPublicUrl(posterPath, { transform: { width: 360, height: 540, quality: 72 } }).data.publicUrl : null,
    } satisfies MovieListing;
  });
    return { listings, total: count ?? listings.length };
  }, PUBLIC_CATALOGUE_TTL_MS);
}

/** Link to a service's package page, optionally preselecting a package. */
export function serviceHref(key: string, packageName?: string | null): string {
  const params = new URLSearchParams({ service: key });
  if (packageName) params.set("package", packageName);
  return `/services/detail?${params.toString()}`;
}

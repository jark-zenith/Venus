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


const PRODUCT_CATEGORY_IMAGES: Record<string, string> = {
  Phones: "https://knjiznica-trzic.splet.arnes.si/files/2024/09/Phones-1.jpg",
  Laptops: "https://firsttekonline.com/wp-content/uploads/2024/08/1-36.webp",
  "Desktop PCs": "https://images.harlander.com/artikel/1000x1000/hp-prodesk-400-g7-sff-mit-optischem-laufwerk-1.jpg",
  Tablets: "https://media.suara.com/pictures/1600x840/2023/12/01/52293-rekomendasi-tablet-murah.jpg",
  Monitors: "https://i5.walmartimages.com/asr/d8ccaeb5-21b2-4bb2-89aa-2ddf72c849fa.bc2ff0bcc7bdb1096f64dbcd56f71688.jpeg",
  "Printers & Office": "https://www.epson.com.tr/_next/image?q=75&url=https%3A%2F%2Fcdn.pdx.stibosystems.com%2Fsubmitted%2Fassets%2F73fc40d2-58cf-334d-a8ab-be4ebec69b2e%2Ff6076b0a-79fb-594f-9bb5-d57e27c80ee9%2Ff6076b0a-79fb-594f-9bb5-d57e27c80ee9_m_jpg_1.jpg%3Fv%3D1762979357330&w=3840",
  Networking: "https://m.media-amazon.com/images/I/41Ms0-19o6L._SL500_.jpg",
  "Computer Accessories": "https://www.wootware.co.za/media/catalog/product/cache/1/image/9df78eab33525d08d6e5fb8d27136e95/7/1/71nksvjmjnl._sl1500_.jpg",
  Storage: "https://media-cdn.bnn.in.th/476325/wd-hdd-ext-1tb-element-usb-30-black-----02-square_medium.jpg",
  "Power & Charging": "https://files.sophie.co.ke/2023/12/oraimo_Traveler_4_20000mAh_2.1A_Triple_Ports_Fast_Charging_LED_Power_Bank-Black_Main_Images3_9472.jpg",
  Audio: "https://cdn-img.oraimo.com/fit-in/600x600/EG/product/2024/02/29/OEB-E105D-680-1.jpg",
  "TVs & Home Entertainment": "https://specials-images.forbesimg.com/imageserve/68e3e511b7748608b65f4853/960x0.jpg",
  Gaming: "https://www.virginmegastore.qa/medias/249469-main.jpg?context=bWFzdGVyfHJvb3R8NDc4ODN8aW1hZ2UvanBlZ3xoZWUvaGJhLzEwNDk1MzQxNDYxNTM0LzI0OTQ2OV9fbWFpbi5qcGd8ZGU3NGM1YmZjY2I0YzI2NjdjYzMwM2JlMzJhMWE0NDdkMDg0NGZlNDU3OTBmODEyNjE3ZWNhNDNjNjdlZDE1Zg",
  "Smart Watches": "https://site.glotelho.cm/media/catalog/product/cache/a58e2aabece67ef1697e83a3a038bdf7/m/o/montre_connect_e_oraimo_watch_4_plus_-_h.webp",
  "CCTV & Security": "https://static-01.daraz.com.bd/p/496e60b5fb8ceaa9b286739c44c02b27.png",
};

function productImageFor(row: { title: string; category: string; image_url: string | null }): string {
  if (typeof row.image_url === "string" && /^https?:\/\//i.test(row.image_url)) return row.image_url;
  const title = row.title.toLowerCase();
  if (title.includes("galaxy a16")) return "https://mosmosbusiness.com/storage/gallery/images/1767215511Samsung-Galaxy-A16-4G.jpg";
  if (title.includes("redmi note 14")) return "https://gomagcdn.ro/domains2/anze.ro/files/product/original/telefon-mobil-xiaomi-redmi-note-14-8gb-ram-256gb-midnight-black-491075.jpg";
  if (title.includes("spark 30")) return "https://newtech.ke/wp-content/uploads/2024/10/Copy-of-2-19.png";
  if (title.includes("latitude 5420")) return "https://cdn.webshopapp.com/shops/271236/files/438632477/image.jpg";
  if (title.includes("ecotank l3250")) return "https://www.epson.com.tr/_next/image?q=75&url=https%3A%2F%2Fcdn.pdx.stibosystems.com%2Fsubmitted%2Fassets%2F73fc40d2-58cf-334d-a8ab-be4ebec69b2e%2Ff6076b0a-79fb-594f-9bb5-d57e27c80ee9%2Ff6076b0a-79fb-594f-9bb5-d57e27c80ee9_m_jpg_1.jpg%3Fv%3D1762979357330&w=3840";
  if (title.includes("archer c6")) return "https://m.media-amazon.com/images/I/41Ms0-19o6L._SL500_.jpg";
  if (title.includes("wh-ch520")) return "https://askdirect.co.uk/cdn/shop/files/English_Product_WH-CH520N_2000x2000_Infographic.png?v=1743938107";
  if (title.includes("jbl flip 6")) return "https://msldigital.com.my/storage/2023/05/a6e94a0da9f8abe4984673b88aba3885.jpeg";
  if (title.includes("galaxy watch 6")) return "https://store.gorecell.ca/cdn/shop/files/f1bf31de0e1b4a6887b9c05070d49f74_1.jpg?v=1727709115";
  if (title.includes("prodesk 400 g7")) return "https://images.harlander.com/artikel/1000x1000/hp-prodesk-400-g7-sff-mit-optischem-laufwerk-1.jpg";
  if (title.includes("mk270") || title.includes("m185")) return "https://www.wootware.co.za/media/catalog/product/cache/1/image/9df78eab33525d08d6e5fb8d27136e95/7/1/71nksvjmjnl._sl1500_.jpg";
  if (title.includes("wd elements") || title.includes("seagate") || title.includes("external hard drive")) return "https://media-cdn.bnn.in.th/476325/wd-hdd-ext-1tb-element-usb-30-black-----02-square_medium.jpg";
  if (title.includes("traveler") || title.includes("power bank")) return "https://files.sophie.co.ke/2023/12/oraimo_Traveler_4_20000mAh_2.1A_Triple_Ports_Fast_Charging_LED_Power_Bank-Black_Main_Images3_9472.jpg";
  if (title.includes("playstation") || title.includes("dualsense")) return "https://www.virginmegastore.qa/medias/249469-main.jpg?context=bWFzdGVyfHJvb3R8NDc4ODN8aW1hZ2UvanBlZ3xoZWUvaGJhLzEwNDk1MzQxNDYxNTM0LzI0OTQ2OV9fbWFpbi5qcGd8ZGU3NGM1YmZjY2I0YzI2NjdjYzMwM2JlMzJhMWE0NDdkMDg0NGZlNDU3OTBmODEyNjE3ZWNhNDNjNjdlZDE1Zg";
  if (title.includes("watch") || title.includes("smart band")) return "https://site.glotelho.cm/media/catalog/product/cache/a58e2aabece67ef1697e83a3a038bdf7/m/o/montre_connect_e_oraimo_watch_4_plus_-_h.webp";
  if (title.includes("hikvision") || title.includes("cctv")) return "https://static-01.daraz.com.bd/p/496e60b5fb8ceaa9b286739c44c02b27.png";
  if (title.includes("freepods 4")) return "https://cdn-img.oraimo.com/fit-in/600x600/EG/product/2024/02/29/OEB-E105D-680-1.jpg";
  return PRODUCT_CATEGORY_IMAGES[row.category] ?? "https://knjiznica-trzic.splet.arnes.si/files/2024/09/Phones-1.jpg";
}

export function serviceShowcaseImage(service: Pick<Service, "title" | "category">): string {
  const title = service.title.toLowerCase();
  if (/mobile app/.test(title)) return "https://techver.se/services/Mobile_Application_Development/1.jpg";
  if (/e-commerce|ecommerce|payment/.test(title)) return "https://knjiznica-trzic.splet.arnes.si/files/2024/09/Phones-1.jpg";
  if (/ui|ux|user experience|interface/.test(title)) return "https://techver.se/services/Mobile_Application_Development/1.jpg";
  if (/brand|logo/.test(title)) return "https://resources.easystore.co/website/images/industry/XAUc7276GnkIsktFnOhAz05XRgutbQS6QjR6wLyH.jpg";
  if (/marketing|seo/.test(title)) return "https://www.hubsterdam.com/hubfs/AI-Generated%20Media/Images/Modern%20Workspace%20with%20Digital%20Devices%20and%20Analytics%20Display-1.png";
  if (/cloud|devops|cybersecurity|security|network|it support/.test(title)) return "https://www.ihelpu.tech/web/image/1816-b1a273e9/servers.png";
  if (/ai|chatbot|automation/.test(title)) return "https://cdn.prod.website-files.com/639afcf2937733fbc94acc76/6678f125b436624c779d36d3_0_skiY2cZvvaQ91Nay.png";
  if (/dashboard|web app/.test(title)) return "https://www.hubsterdam.com/hubfs/AI-Generated%20Media/Images/Modern%20Workspace%20with%20Digital%20Devices%20and%20Analytics%20Display-1.png";
  return "https://cdn.prod.website-files.com/639afcf2937733fbc94acc76/6678f125b436624c779d36d3_0_skiY2cZvvaQ91Nay.png";
}

export async function fetchShopProducts(limit = 60): Promise<ShopProduct[]> {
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
// Movie Shop preview (read-only). Published titles are shown here as enquiry
// opportunities; the /movie-shop page captures customer contact details and
// does not start checkout or take payment.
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
  const client = await getSupabase();
  const { data, error, count } = await client
    .from("movie_shop_products")
    .select("id,title,product_type,release_year,genres,age_rating,runtime_minutes,episode_count,price_kes,poster_path", {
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

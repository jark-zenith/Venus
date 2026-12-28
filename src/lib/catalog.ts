import { toUserError } from "./errors";
import { getSupabase } from "./supabase";
import { getCachedPublicData } from "./public-cache";

/** Service catalogue loaded live from public.service_catalog (no hardcoded copy). */

export interface ServicePackage {
  name: string;
  priceKes: number;
  description: string;
}

export interface Service {
  id: string;
  key: string;
  title: string;
  description: string;
  category: string;
  icon: string;
  billingCadence: "one_time" | "monthly";
  packages: ServicePackage[];
  sortOrder: number;
  isActive: boolean;
}

const SERVICE_COLUMNS = "id,service_key,title,description,category,icon,billing_period,packages,sort_order,is_active";

export function parsePackages(raw: unknown): ServicePackage[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const value = entry as Record<string, unknown>;
    const price = Number(value.price_kes);
    if (typeof value.name !== "string" || !value.name.trim() || !Number.isFinite(price)) return [];
    return [{ name: value.name.trim(), priceKes: Math.round(price), description: typeof value.description === "string" ? value.description : "" }];
  });
}

export function parseService(row: Record<string, unknown>): Service {
  return {
    id: String(row.id ?? ""),
    key: String(row.service_key ?? ""),
    title: String(row.title ?? ""),
    description: String(row.description ?? ""),
    category: String(row.category ?? ""),
    icon: String(row.icon ?? ""),
    billingCadence: row.billing_period === "monthly" ? "monthly" : "one_time",
    packages: parsePackages(row.packages),
    sortOrder: Number(row.sort_order ?? 0),
    isActive: row.is_active !== false,
  };
}

export function startingPrice(service: Pick<Service, "packages">): number | null {
  if (service.packages.length === 0) return null;
  return Math.min(...service.packages.map((item) => item.priceKes));
}

export async function fetchActiveServices(): Promise<Service[]> {
  const client = await getSupabase();
  const { data, error } = await client
    .from("service_catalog")
    .select(SERVICE_COLUMNS)
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  if (error) throw toUserError(error, "The service catalogue could not be loaded.");
  return (data ?? []).map((row) => parseService(row as Record<string, unknown>));
}

/** All rows the caller may read (catalogue managers also see inactive entries). */
export async function fetchCatalogueForEditing(): Promise<Service[]> {
  const client = await getSupabase();
  const { data, error } = await client.from("service_catalog").select(SERVICE_COLUMNS).order("sort_order", { ascending: true });
  if (error) throw toUserError(error, "The service catalogue could not be loaded.");
  return (data ?? []).map((row) => parseService(row as Record<string, unknown>));
}

export async function fetchService(key: string): Promise<Service | null> {
  if (!/^[a-z0-9-]{2,60}$/.test(key)) return null;
  return getCachedPublicData(`service-detail:active:${key}`, async () => {
    const client = await getSupabase();
    const { data, error } = await client
      .from("service_catalog")
      .select(SERVICE_COLUMNS)
      .eq("service_key", key)
      .eq("is_active", true)
      .maybeSingle();
    if (error) throw toUserError(error, "This service could not be loaded.");
    return data ? parseService(data as Record<string, unknown>) : null;
  }, 60_000);
}

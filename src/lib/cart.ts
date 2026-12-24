import { useSyncExternalStore } from "react";

/**
 * The request basket lives in this browser only. It holds the services a
 * visitor wants Venus to quote; prices are indicative snapshots and are
 * re-validated by the database when the order is submitted.
 */

export type Timeline = "asap" | "1-month" | "1-3-months" | "flexible";
export type BillingPeriod = "one_time" | "monthly";

export interface CartItem {
  id: string;
  serviceKey: string;
  serviceTitle: string;
  serviceIcon: string;
  packageName: string | null;
  priceKes: number | null;
  billingCadence: BillingPeriod;
  requirements: string;
  timeline: Timeline | "";
}

export const CART_LIMIT = 10;
export const REQUIREMENTS_MIN = 20;
export const REQUIREMENTS_MAX = 3500;
export const TIMELINES: Timeline[] = ["asap", "1-month", "1-3-months", "flexible"];

const STORAGE_KEY = "venus_request_basket_v2";
const EMPTY: CartItem[] = [];
const listeners = new Set<() => void>();
let cache: CartItem[] | null = null;

function isCartItem(value: unknown): value is CartItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    typeof item.serviceKey === "string" &&
    /^[a-z0-9-]{2,60}$/.test(item.serviceKey) &&
    typeof item.serviceTitle === "string" &&
    (item.packageName === null || typeof item.packageName === "string") &&
    (item.priceKes === null || typeof item.priceKes === "number") &&
    (item.billingCadence === "one_time" || item.billingCadence === "monthly") &&
    typeof item.requirements === "string"
  );
}

export function parseCart(raw: string | null): CartItem[] {
  if (!raw) return EMPTY;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY;
    return parsed
      .filter(isCartItem)
      .slice(0, CART_LIMIT)
      .map((item) => ({
        ...item,
        serviceIcon: typeof item.serviceIcon === "string" ? item.serviceIcon : "",
        timeline: TIMELINES.includes(item.timeline as Timeline) ? item.timeline : "",
        requirements: item.requirements.slice(0, REQUIREMENTS_MAX),
      }));
  } catch {
    return EMPTY;
  }
}

function readStorage(): CartItem[] {
  try {
    return parseCart(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return EMPTY;
  }
}

function write(items: CartItem[]): void {
  cache = items;
  try {
    // The basket contains only catalogue selection and draft requirements, never credentials, payment tokens or account/contact data.
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); // lgtm [js/clear-text-storage-of-sensitive-data]
  } catch {
    // The basket still works for this page view when storage is unavailable.
  }
  listeners.forEach((listener) => listener());
}

export function getCart(): CartItem[] {
  if (cache === null) cache = readStorage();
  return cache;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    cache = readStorage();
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useCart(): CartItem[] {
  return useSyncExternalStore(subscribe, getCart, () => EMPTY);
}

export type AddResult = { ok: true; item: CartItem } | { ok: false; reason: "duplicate" | "full" };

function createItemId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** True when this service and package combination is already in the basket. */
export function isInCart(items: readonly CartItem[], serviceKey: string, packageName: string | null): boolean {
  return items.some((item) => item.serviceKey === serviceKey && item.packageName === packageName);
}

export function addToCart(
  input: Omit<CartItem, "id" | "requirements" | "timeline">,
  details: Partial<Pick<CartItem, "requirements" | "timeline">> = {},
): AddResult {
  const items = getCart();
  if (isInCart(items, input.serviceKey, input.packageName)) {
    return { ok: false, reason: "duplicate" };
  }
  if (items.length >= CART_LIMIT) return { ok: false, reason: "full" };
  const item: CartItem = {
    ...input,
    id: createItemId(),
    requirements: (details.requirements ?? "").slice(0, REQUIREMENTS_MAX),
    timeline: details.timeline && TIMELINES.includes(details.timeline as Timeline) ? details.timeline : "",
  };
  write([...items, item]);
  return { ok: true, item };
}

export function updateCartItem(id: string, patch: Partial<Pick<CartItem, "requirements" | "timeline">>): void {
  const safe: Partial<Pick<CartItem, "requirements" | "timeline">> = { ...patch };
  if (typeof safe.requirements === "string") safe.requirements = safe.requirements.slice(0, REQUIREMENTS_MAX);
  if (safe.timeline !== undefined && safe.timeline !== "" && !TIMELINES.includes(safe.timeline as Timeline)) safe.timeline = "";
  write(getCart().map((item) => (item.id === id ? { ...item, ...safe } : item)));
}

export function removeFromCart(id: string): void {
  write(getCart().filter((item) => item.id !== id));
}

export function clearCart(): void {
  write([]);
}

export interface CartTotals {
  count: number;
  oneTimeKes: number;
  monthlyKes: number;
}

export function cartTotals(items: readonly CartItem[]): CartTotals {
  return items.reduce<CartTotals>(
    (totals, item) => ({
      count: totals.count + 1,
      oneTimeKes: totals.oneTimeKes + (item.billingCadence === "one_time" ? item.priceKes ?? 0 : 0),
      monthlyKes: totals.monthlyKes + (item.billingCadence === "monthly" ? item.priceKes ?? 0 : 0),
    }),
    { count: 0, oneTimeKes: 0, monthlyKes: 0 },
  );
}

/** Problems that would make the database reject the order, keyed by item id. */
export function validateCart(items: readonly CartItem[]): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const item of items) {
    const length = item.requirements.trim().length;
    if (length < REQUIREMENTS_MIN) problems[item.id] = `Describe what you need in at least ${REQUIREMENTS_MIN} characters.`;
    else if (length > REQUIREMENTS_MAX) problems[item.id] = `Keep this under ${REQUIREMENTS_MAX.toLocaleString("en-KE")} characters.`;
  }
  return problems;
}

export function toOrderItems(items: readonly CartItem[]) {
  return items.map((item) => ({
    service_key: item.serviceKey,
    package: item.packageName,
    requirements: item.requirements.trim(),
    timeline: item.timeline || null,
  }));
}

// ---------------------------------------------------------------------------
// Keeping the basket in step with the live catalogue
// ---------------------------------------------------------------------------

/** The catalogue fields the basket depends on (a Service from catalog.ts fits). */
export interface CatalogueEntry {
  key: string;
  title: string;
  icon: string;
  billingPeriod: BillingPeriod;
  packages: ReadonlyArray<{ name: string; priceKes: number }>;
}

export type CartIssue = "service_unavailable" | "package_unavailable";

export const CART_ISSUE_MESSAGES: Record<CartIssue, string> = {
  service_unavailable: "This service is no longer offered online. Remove it to continue.",
  package_unavailable: "This package is no longer offered. Remove it and choose a current package.",
};

function matchPackage(entry: CatalogueEntry, packageName: string | null) {
  return entry.packages.find((pkg) => pkg.name === packageName);
}

/** Items the database would reject because the service or package changed, keyed by item id. */
export function findCartIssues(items: readonly CartItem[], catalogue: readonly CatalogueEntry[]): Record<string, CartIssue> {
  const byKey = new Map(catalogue.map((entry) => [entry.key, entry]));
  const issues: Record<string, CartIssue> = {};
  for (const item of items) {
    const entry = byKey.get(item.serviceKey);
    if (!entry) issues[item.id] = "service_unavailable";
    else if (entry.packages.length > 0 && !matchPackage(entry, item.packageName)) issues[item.id] = "package_unavailable";
  }
  return issues;
}

/**
 * Refresh the stored title, icon, billing cadence and indicative price of each
 * item from the live catalogue so totals stay current. Prices are still only
 * indicative: the database snapshots them again when the order is submitted.
 */
export function refreshCartSnapshots(catalogue: readonly CatalogueEntry[]): void {
  const byKey = new Map(catalogue.map((entry) => [entry.key, entry]));
  let changed = false;
  const next = getCart().map((item) => {
    const entry = byKey.get(item.serviceKey);
    if (!entry) return item;
    let packageName = item.packageName;
    let priceKes: number | null = null;
    if (entry.packages.length > 0) {
      const match = matchPackage(entry, item.packageName);
      if (!match) return item;
      priceKes = match.priceKes;
    } else {
      packageName = null;
    }
    if (
      item.serviceTitle === entry.title &&
      item.serviceIcon === entry.icon &&
      item.billingCadence === entry.billingPeriod &&
      item.packageName === packageName &&
      item.priceKes === priceKes
    ) {
      return item;
    }
    changed = true;
    return { ...item, serviceTitle: entry.title, serviceIcon: entry.icon, billingCadence: entry.billingPeriod, packageName, priceKes };
  });
  if (changed) write(next);
}

import { useSyncExternalStore } from "react";

export interface ProductCartProduct {
  id: string;
  title: string;
  category: string;
  condition: "new" | "refurbished" | "used" | "confirm";
  imageUrl: string | null;
  priceKes: number | null;
}
export interface ProductPurchaseItem extends Omit<ProductCartProduct, "priceKes"> { priceKes: number; quantity: number }
export type ProductQuoteItem = Omit<ProductCartProduct, "priceKes">;
export interface ProductCartSnapshot { purchaseItems: ProductPurchaseItem[]; quoteItems: ProductQuoteItem[] }

const KEY = "venus_device_cart_v1";
const EMPTY: ProductCartSnapshot = { purchaseItems: [], quoteItems: [] };
const listeners = new Set<() => void>();
let snapshot: ProductCartSnapshot | null = null;

function validProduct(value: unknown): value is ProductCartProduct {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === "string" && typeof item.title === "string" &&
    typeof item.category === "string" && ["new", "refurbished", "used", "confirm"].includes(String(item.condition)) &&
    (item.priceKes === undefined || item.priceKes === null || (typeof item.priceKes === "number" && Number.isSafeInteger(item.priceKes) && item.priceKes >= 0));
}
function isPurchaseItem(value: unknown): value is ProductPurchaseItem {
  if (!validProduct(value)) return false;
  const item = value as ProductCartProduct & { quantity?: unknown };
  return typeof item.priceKes === "number" && Number.isInteger(item.quantity) && Number(item.quantity) >= 1 && Number(item.quantity) <= 10;
}
function read(): ProductCartSnapshot {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<ProductCartSnapshot>;
    let remaining = 10;
    const purchaseItems = Array.isArray(parsed.purchaseItems) ? parsed.purchaseItems.filter(isPurchaseItem).slice(0, 10).map((item) => {
      const quantity = Math.min(item.quantity, remaining);
      remaining -= quantity;
      return { ...item, quantity };
    }).filter((item) => item.quantity > 0) : [];
    const quoteItems = Array.isArray(parsed.quoteItems) ? parsed.quoteItems.filter(validProduct).slice(0, 10).map((item) => ({
      id: item.id, title: item.title, category: item.category, condition: item.condition, imageUrl: item.imageUrl,
    })) : [];
    return { purchaseItems, quoteItems };
  } catch { return EMPTY; }
}
function getSnapshot(): ProductCartSnapshot { if (snapshot === null) snapshot = read(); return snapshot; }
function notify() { listeners.forEach((listener) => listener()); }
function write(next: ProductCartSnapshot) {
  snapshot = next;
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* Keep this session usable if storage is unavailable. */ }
  notify();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => { if (event.key === KEY) { snapshot = read(); notify(); } };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(listener); window.removeEventListener("storage", onStorage); };
}
export function useProductCart(): ProductCartSnapshot { return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY); }
export function addProductToCart(product: ProductCartProduct) {
  if (!validProduct(product)) return false;
  const priceKes = product.priceKes;
  if (typeof priceKes !== "number" || !Number.isSafeInteger(priceKes) || priceKes < 1) return false;
  const current = getSnapshot();
  const totalQuantity = current.purchaseItems.reduce((sum, item) => sum + item.quantity, 0);
  if (totalQuantity >= 10) return false;
  const found = current.purchaseItems.find((item) => item.id === product.id);
  const purchaseItems = found
    ? current.purchaseItems.map((item) => item.id === product.id ? { ...item, quantity: Math.min(10, item.quantity + 1) } : item)
    : [...current.purchaseItems, { ...product, priceKes, quantity: 1 }];
  write({ ...current, purchaseItems });
  return true;
}
export function addProductQuote(product: ProductCartProduct) {
  if (!validProduct(product)) return false;
  const current = getSnapshot();
  if (current.quoteItems.some((item) => item.id === product.id)) return true;
  if (current.quoteItems.length >= 10) return false;
  const { priceKes: _price, ...quoteItem } = product;
  write({ ...current, quoteItems: [...current.quoteItems, quoteItem] });
  return true;
}
export function setProductQuantity(id: string, quantity: number) {
  const current = getSnapshot();
  const target = current.purchaseItems.find((item) => item.id === id);
  if (!target) return;
  const otherQuantity = current.purchaseItems.filter((item) => item.id !== id).reduce((sum, item) => sum + item.quantity, 0);
  const maximum = Math.max(1, 10 - otherQuantity);
  const safe = Math.max(1, Math.min(maximum, Math.trunc(quantity) || 1));
  write({ ...current, purchaseItems: current.purchaseItems.map((item) => item.id === id ? { ...item, quantity: safe } : item) });
}
export function removeProductFromCart(id: string) { write({ ...getSnapshot(), purchaseItems: getSnapshot().purchaseItems.filter((item) => item.id !== id) }); }
export function removeProductQuote(id: string) { write({ ...getSnapshot(), quoteItems: getSnapshot().quoteItems.filter((item) => item.id !== id) }); }
export function clearProductCart() { write({ purchaseItems: [], quoteItems: [] }); }
export function clearProductPurchaseCart() { write({ ...getSnapshot(), purchaseItems: [] }); }
export function clearProductQuoteCart() { write({ ...getSnapshot(), quoteItems: [] }); }

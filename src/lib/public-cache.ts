const STORAGE_PREFIX = "venus:public-cache:v1:";

interface CacheEntry<T> {
  expiresAt: number;
  value?: T;
  promise?: Promise<T>;
}

interface StoredEntry<T> {
  storedAt: number;
  value: T;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();

function storageKey(key: string): string {
  return STORAGE_PREFIX + key;
}

function readStored<T>(key: string, ttlMs: number): StoredEntry<T> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(storageKey(key));
    if (!raw) return null;
    const entry = JSON.parse(raw) as StoredEntry<T>;
    const age = Date.now() - Number(entry.storedAt);
    if (!Number.isFinite(age) || age < 0 || age >= ttlMs || !Object.prototype.hasOwnProperty.call(entry, "value")) {
      window.sessionStorage.removeItem(storageKey(key));
      return null;
    }
    return entry;
  } catch {
    return null;
  }
}

function writeStored<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(storageKey(key), JSON.stringify({ storedAt: Date.now(), value } satisfies StoredEntry<T>));
  } catch {
    // Storage can be disabled or full. The in-memory cache still works.
  }
}

/** Cache public, non-user-specific catalogue data and coalesce concurrent requests. */
export function getCachedPublicData<T>(key: string, fetcher: () => Promise<T>, ttlMs = 60_000): Promise<T> {
  const now = Date.now();
  const cached = memoryCache.get(key) as CacheEntry<T> | undefined;
  if (cached?.promise) return cached.promise;
  if (cached && cached.expiresAt > now && Object.prototype.hasOwnProperty.call(cached, "value")) {
    return Promise.resolve(cached.value as T);
  }
  if (cached) memoryCache.delete(key);

  const stored = readStored<T>(key, ttlMs);
  if (stored) {
    memoryCache.set(key, { expiresAt: stored.storedAt + ttlMs, value: stored.value });
    return Promise.resolve(stored.value);
  }

  const promise = fetcher().then((value) => {
    memoryCache.set(key, { expiresAt: Date.now() + ttlMs, value });
    writeStored(key, value);
    return value;
  }).catch((error) => {
    memoryCache.delete(key);
    throw error;
  });
  memoryCache.set(key, { expiresAt: now + ttlMs, promise });
  return promise;
}

/** Invalidate one public cache entry after a known catalogue update. */
export function invalidatePublicDataCache(key: string): void {
  memoryCache.delete(key);
  if (typeof window === "undefined") return;
  try { window.sessionStorage.removeItem(storageKey(key)); } catch { /* storage unavailable */ }
}

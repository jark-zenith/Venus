import routeTable from "./routes.json" with { type: "json" };

export type RouteArea = "store" | "auth" | "workspace" | "admin";

export interface AppRoute {
  path: string;
  area: RouteArea;
  index: boolean;
  title: string;
  description: string;
}

export const appRoutes = routeTable as AppRoute[];

/** Collapse trailing slashes so /services/ and /services resolve to one route. */
export function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

export function matchAppRoute(pathname: string): AppRoute | undefined {
  const path = normalizePath(pathname);
  return appRoutes.find((route) => route.path === path);
}

/**
 * Accept same-site React routes and the two legacy account destinations used
 * by existing account/verification flows. Never accept an external origin.
 */
export function safeNextPath(value: string | null | undefined, fallback = "/workspace"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  try {
    const url = new URL(value, "https://venus.invalid");
    if (url.origin !== "https://venus.invalid") return fallback;
    const legacyAccountPath = /^\\/(?:account|verify)\\/?$/i.test(url.pathname);
    return matchAppRoute(url.pathname) || legacyAccountPath
      ? url.pathname + url.search + url.hash
      : fallback;
  } catch {
    return fallback;
  }
}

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
 * Accept only same-site React routes as post-login destinations, so a crafted
 * ?next= value can never send someone to another website.
 */
export function safeNextPath(value: string | null | undefined, fallback = "/workspace"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  try {
    const url = new URL(value, "https://venus.invalid");
    if (url.origin !== "https://venus.invalid") return fallback;
    return matchAppRoute(url.pathname) ? url.pathname + url.search : fallback;
  } catch {
    return fallback;
  }
}

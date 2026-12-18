import { Link, useRouter } from "@/app/router";

/** Adapter so the ported VenusHQ pages can keep their `navigate` / `useLocation` calls on Venus's router. */
export { Link };

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  if (/^https?:\/\//.test(to)) {
    window.location.assign(to);
    return;
  }
  if (opts.replace) window.history.replaceState(null, "", to);
  else window.history.pushState(null, "", to);
  // Venus's RouterProvider listens for popstate and re-reads the location.
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo({ top: 0 });
}

export function useLocation() {
  const r = useRouter();
  return { path: r.pathname, search: r.search, hash: r.hash };
}

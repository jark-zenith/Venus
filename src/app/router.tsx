import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";
import { hashTargetId } from "./hashTarget";
import { matchAppRoute, normalizePath } from "./routes";

/**
 * A deliberately small History API router. Every React route is also
 * prerendered as its own HTML file (the host has no SPA fallback), so a full
 * page load always works; client-side navigation is only an enhancement.
 */

interface RouterState {
  pathname: string;
  search: string;
  hash: string;
}

interface RouterValue extends RouterState {
  params: URLSearchParams;
  navigate: (to: string, options?: { replace?: boolean }) => void;
}

const RouterContext = createContext<RouterValue | null>(null);

function readLocation(): RouterState {
  return {
    pathname: normalizePath(window.location.pathname),
    search: window.location.search,
    hash: window.location.hash,
  };
}

function isClientRoutable(url: URL): boolean {
  // Venus City's page has its own content security policy, so it always needs a full page load.
  if (/^\/venus-city(\/|$)/.test(url.pathname) && !window.location.pathname.startsWith("/venus-city")) return false;
  return url.origin === window.location.origin && Boolean(matchAppRoute(url.pathname));
}

export function RouterProvider({
  children,
  fullPageNavigation = false,
}: {
  children: ReactNode;
  /** Legacy content uses the shared header but is not mounted inside the React route switch. */
  fullPageNavigation?: boolean;
}) {
  const [state, setState] = useState<RouterState>(readLocation);

  useEffect(() => {
    const onPopState = () => setState(readLocation());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = useCallback((to: string, options?: { replace?: boolean }) => {
    const url = new URL(to, window.location.href);
    if (fullPageNavigation || !isClientRoutable(url)) {
      if (options?.replace) window.location.replace(url.href);
      else window.location.assign(url.href);
      return;
    }
    const next = normalizePath(url.pathname) + url.search + url.hash;
    if (options?.replace) window.history.replaceState(null, "", next);
    else window.history.pushState(null, "", next);
    setState(readLocation());
    if (url.hash) {
      const id = hashTargetId(url.hash);
      const scrollToHash = (attempt = 0) => {
        const target = id ? document.getElementById(id) : null;
        if (target) target.scrollIntoView();
        else if (attempt < 20) window.setTimeout(() => scrollToHash(attempt + 1), 50);
      };
      window.requestAnimationFrame(() => scrollToHash());
    } else {
      window.scrollTo({ top: 0 });
    }
  }, [fullPageNavigation]);

  const value = useMemo<RouterValue>(
    () => ({ ...state, params: new URLSearchParams(state.search), navigate }),
    [state, navigate],
  );

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter(): RouterValue {
  const value = useContext(RouterContext);
  if (!value) throw new Error("useRouter must be used inside RouterProvider.");
  return value;
}

export type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { to: string };

/** Anchor that navigates client-side for React routes and normally otherwise. */
export function Link({ to, onClick, target, ...rest }: LinkProps) {
  const { navigate } = useRouter();
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      (target && target !== "_self")
    ) {
      return;
    }
    const url = new URL(to, window.location.href);
    if (!isClientRoutable(url)) return;
    event.preventDefault();
    navigate(to);
  };
  return <a href={to} target={target} onClick={handleClick} {...rest} />;
}

/** True when the current path equals `path`, or is nested below it when `prefix` is set. */
export function useIsActive(path: string, prefix = false): boolean {
  const { pathname } = useRouter();
  return prefix ? pathname === path || pathname.startsWith(path + "/") : pathname === path;
}

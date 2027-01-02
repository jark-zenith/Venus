import { lazy, Suspense, useEffect, useMemo } from "react";
import { parseLegacyHtml } from "./parseLegacyHtml";
import { RouterProvider } from "@/app/router";
import { ReportIssueWidget } from "@/components/layout/ReportIssueWidget";

type LegacyScript = {
  src: string | null;
  content: string;
  attributes: Array<[string, string]>;
};

type LegacyDocument = {
  bodyHtml: string;
  bodyAttributes: Array<[string, string]>;
  headNodes: Element[];
  scripts: LegacyScript[];
  title: string;
};

declare global {
  interface Window {
    __VENUS_LEGACY_SCRIPTS_LOADED__?: boolean;
  }
}

const LegacyPublicShell = lazy(() => import("@/components/layout/LegacyPublicShell"));

const legacyPages = import.meta.glob<string>("../legacy-pages/**/*.html", {
  eager: true,
  query: "?raw",
  import: "default",
});

// Short public URLs published by scripts/prerender.mjs. They must resolve to
// the same source page, otherwise hydration swaps the prerendered document for
// the "Page not found" page.
const pageAliases: Record<string, string> = {
  privacy: "legal/privacy",
  terms: "legal/terms",
};

function resolvePageKey(): string {
  let pathname = decodeURIComponent(window.location.pathname).replace(/^\/+/, "").replace(/\/+$/, "");
  pathname = pathname.replace(/\.html$/i, "");
  pathname = pageAliases[pathname] ?? pathname;

  if (!pathname || pathname === "index") {
    pathname = "index.html";
  } else if (pathname === "admin" || pathname === "admin/index") {
    pathname = "admin/index.html";
  } else if (pathname.endsWith("/index")) {
    pathname += ".html";
  } else {
    pathname += ".html";
  }

  return "../legacy-pages/" + pathname;
}

/** Staff and account areas retain their purpose-built legacy navigation. */
function usesPublicShell(): boolean {
  return !/^\/(?:admin|account|verify)(?:\/|$)/i.test(window.location.pathname);
}

function cleanPageUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("#") || /^(mailto|tel|javascript|data):/i.test(trimmed)) return value;

  try {
    const routeBase = window.location.origin + (window.location.pathname.replace(/\/+$/, "") || "/");
    const url = new URL(trimmed, routeBase);
    if (url.origin !== window.location.origin) return value;
    if (url.pathname === "/index.html") url.pathname = "/";
    else if (url.pathname.endsWith("/index.html")) url.pathname = url.pathname.slice(0, -"/index.html".length) || "/";
    else if (url.pathname.endsWith(".html")) url.pathname = url.pathname.slice(0, -".html".length) || "/";
    return url.pathname + url.search + url.hash;
  } catch {
    return value;
  }
}

function normalizePageLinks(root: ParentNode): void {
  const selector = "[href], [action], [formaction], [data-href]";
  const elements: Element[] = [];
  if (root instanceof Element && root.matches(selector)) elements.push(root);
  elements.push(...Array.from(root.querySelectorAll(selector)));

  for (const element of elements) {
    for (const attribute of ["href", "action", "formaction", "data-href"]) {
      const value = element.getAttribute(attribute);
      if (value !== null) {
        const normalized = cleanPageUrl(value);
        if (normalized !== value) element.setAttribute(attribute, normalized);
      }
    }
  }
}

function readLegacyDocument(source: string, publicShell: boolean): LegacyDocument {
  const documentSource = new DOMParser().parseFromString(source, "text/html");
  normalizePageLinks(documentSource);

  const pageCsp = documentSource.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content") ?? "";
  // Legal pages set default-src 'none', so the React shell never loads. Keep
  // their own header, footer and main; legal.css styles main for side padding.
  const scriptLockedLegalPage = /(?:^|;)\s*default-src\s+'none'/i.test(pageCsp);

  if (publicShell && !scriptLockedLegalPage) {
    // Public legacy content now sits inside the same React storefront shell.
    // Remove the old mount points so info-pages.js cannot inject a second nav.
    documentSource.querySelectorAll("#site-header, #site-footer").forEach((node) => node.remove());
    documentSource.querySelectorAll("body > header, body > footer").forEach((node) => node.remove());
    // The public shell owns the main landmark. Nested main elements are invalid.
    documentSource.querySelectorAll("main").forEach((main) => {
      const replacement = documentSource.createElement("div");
      for (const attribute of Array.from(main.attributes)) replacement.setAttribute(attribute.name, attribute.value);
      replacement.innerHTML = main.innerHTML;
      main.replaceWith(replacement);
    });
    // Reuse the current photo-led Venus storefront hero on every public page.
    documentSource.querySelectorAll(".page-hero").forEach((hero) => hero.classList.add("venus-storefront-hero"));
  }

  const scripts = Array.from(documentSource.querySelectorAll("script"))
    .filter((script) => {
      const src = script.getAttribute("src") ?? "";
      return !(publicShell && /(?:^|\/)info-pages\.js(?:[?#]|$)/i.test(src));
    })
    .map((script) => ({
      src: script.getAttribute("src"),
      content: script.textContent || "",
      attributes: Array.from(script.attributes).map((attribute) => [attribute.name, attribute.value] as [string, string]),
    }));

  documentSource.querySelectorAll("script").forEach((script) => script.remove());

  const headNodes = Array.from(documentSource.head.children).filter((element) => {
    if (element.tagName === "TITLE") return false;
    if (element.tagName === "SCRIPT") return false;
    if (element.tagName === "META" && element.hasAttribute("charset")) return false;
    return true;
  });

  return {
    bodyHtml: documentSource.body.innerHTML,
    bodyAttributes: Array.from(documentSource.body.attributes).map((attribute) => [attribute.name, attribute.value]),
    headNodes,
    scripts,
    title: documentSource.title || "Venus",
  };
}

function loadLegacyScript(specification: LegacyScript): Promise<void> {
  const script = document.createElement("script");

  for (const [name, value] of specification.attributes) {
    if (name === "src" || name === "async" || name === "defer") continue;
    script.setAttribute(name, value);
  }

  if (!specification.src) {
    script.textContent = specification.content;
    document.body.appendChild(script);
    return Promise.resolve();
  }

  script.async = false;
  const routeBase = window.location.origin + (window.location.pathname.replace(/\/+$/, "") || "/");
  script.src = new URL(specification.src, routeBase).href;

  return new Promise((resolve) => {
    script.onload = () => resolve();
    script.onerror = () => {
      console.error("A Venus page script could not be loaded:", script.src);
      resolve();
    };
    document.body.appendChild(script);
  });
}

async function loadLegacyScripts(specifications: LegacyScript[]): Promise<void> {
  let index = 0;
  while (index < specifications.length) {
    if (!specifications[index].src) {
      await loadLegacyScript(specifications[index]);
      index += 1;
      continue;
    }

    const batch: Promise<void>[] = [];
    while (index < specifications.length && specifications[index].src) {
      batch.push(loadLegacyScript(specifications[index]));
      index += 1;
    }
    await Promise.all(batch);
  }
}

export default function LegacyPage() {
  const publicShell = usesPublicShell();
  const source = legacyPages[resolvePageKey()];
  const page = useMemo(() => (source ? readLegacyDocument(source, publicShell) : null), [source, publicShell]);

  useEffect(() => {
    if (!page) return;

    const cleanPath = window.location.pathname.replace(/\/index\.html$/i, "").replace(/\.html$/i, "") || "/";
    if (cleanPath !== window.location.pathname) {
      window.history.replaceState(window.history.state, "", cleanPath + window.location.search + window.location.hash);
    }

    document.title = page.title;

    for (const [name, value] of page.bodyAttributes) {
      if (name === "class") {
        document.body.className = value;
      } else {
        document.body.setAttribute(name, value);
      }
    }

    if (import.meta.env.DEV) {
      document.head.querySelectorAll("[data-venus-page-head]").forEach((node) => node.remove());
      for (const node of page.headNodes) {
        if (node.tagName === "META" && node.getAttribute("http-equiv")?.toLowerCase() === "content-security-policy") {
          continue;
        }
        const clone = document.importNode(node, true) as HTMLElement;
        clone.setAttribute("data-venus-page-head", "");
        document.head.appendChild(clone);
      }
    }

    normalizePageLinks(document.body);
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "attributes" && mutation.target instanceof Element) {
          normalizePageLinks(mutation.target);
        }
        mutation.addedNodes.forEach((node) => {
          if (node instanceof Element) normalizePageLinks(node);
        });
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["href", "action", "formaction", "data-href"],
    });

    return () => observer.disconnect();
  }, [page]);

  const content = page
    ? parseLegacyHtml(page.bodyHtml)
    : <section className="mx-auto max-w-xl px-5 py-16"><h1>Page not found</h1><p>The page you requested does not exist.</p><a href="/">Return to Venus</a></section>;

  // Scripts must start after the page markup is in the document. The public
  // shell is lazy, so loading them from the outer effect ran careers.js and
  // similar forms before their fields existed.
  const scripts = page ? <LegacyScripts scripts={page.scripts} /> : null;

  if (!publicShell) {
    return (
      <RouterProvider fullPageNavigation>
        <ReportIssueWidget position={window.location.pathname.startsWith("/admin") ? "right" : "left"} />
        {content}
        {scripts}
      </RouterProvider>
    );
  }

  return (
    <Suspense fallback={<div className="min-h-screen px-5 py-16 text-center">Loading Venus…</div>}>
      <LegacyPublicShell>
        {content}
        {scripts}
      </LegacyPublicShell>
    </Suspense>
  );
}

function LegacyScripts({ scripts }: { scripts: LegacyScript[] }) {
  useEffect(() => {
    if (window.__VENUS_LEGACY_SCRIPTS_LOADED__) return;
    window.__VENUS_LEGACY_SCRIPTS_LOADED__ = true;
    void loadLegacyScripts(scripts);
  }, [scripts]);
  return null;
}

import { useEffect, useMemo } from "react";
import parse from "html-react-parser";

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

const legacyPages = import.meta.glob<string>("../legacy-pages/**/*.html", {
  eager: true,
  query: "?raw",
  import: "default",
});

function resolvePageKey(): string {
  let pathname = decodeURIComponent(window.location.pathname).replace(/^\\/+/, "");

  if (!pathname || pathname === "index.html") {
    pathname = "index.html";
  } else if (pathname === "admin" || pathname === "admin/") {
    pathname = "admin/index.html";
  } else if (pathname.endsWith("/")) {
    pathname += "index.html";
  }

  return "../legacy-pages/" + pathname;
}

function readLegacyDocument(source: string): LegacyDocument {
  const documentSource = new DOMParser().parseFromString(source, "text/html");
  const scripts = Array.from(documentSource.querySelectorAll("script")).map((script) => ({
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
  script.src = new URL(specification.src, document.baseURI).href;

  return new Promise((resolve) => {
    script.onload = () => resolve();
    script.onerror = () => {
      console.error("A Venus page script could not be loaded:", script.src);
      resolve();
    };
    document.body.appendChild(script);
  });
}

export default function LegacyPage() {
  const source = legacyPages[resolvePageKey()];
  const page = useMemo(() => (source ? readLegacyDocument(source) : null), [source]);

  useEffect(() => {
    if (!page) return;

    document.title = page.title;
    document.body.className = "";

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

    if (!window.__VENUS_LEGACY_SCRIPTS_LOADED__) {
      window.__VENUS_LEGACY_SCRIPTS_LOADED__ = true;
      void (async () => {
        for (const script of page.scripts) {
          await loadLegacyScript(script);
        }
      })();
    }
  }, [page]);

  if (!page) {
    return <main><h1>Page not found</h1><p>The page you requested does not exist.</p><a href="/">Return to Venus</a></main>;
  }

  return <>{parse(page.bodyHtml)}</>;
}

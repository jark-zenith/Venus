import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import parse from "html-react-parser";
import { JSDOM } from "jsdom";

const sourceRoot = path.resolve("src/legacy-pages");
const outputRoot = path.resolve("dist");
const shell = readFileSync(path.join(outputRoot, "index.html"), "utf8");
const shellDocument = new JSDOM(shell).window.document;
const bundleScript = shellDocument.querySelector('script[type="module"][src]');

if (!bundleScript) {
  throw new Error("The Vite application bundle was not found in dist/index.html.");
}

const applicationScript = bundleScript.outerHTML;
const applicationResources = Array.from(shellDocument.head.querySelectorAll('link[rel="stylesheet"], link[rel="modulepreload"]'))
  .map((element) => element.outerHTML)
  .join("");

function listHtmlFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    return entry.isDirectory() ? listHtmlFiles(fullPath) : (entry.isFile() && entry.name.endsWith(".html") ? [fullPath] : []);
  });
}

function escapeAttribute(value) {
  return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function serializeAttributes(element) {
  return Array.from(element.attributes)
    .map((attribute) => " " + attribute.name + '="' + escapeAttribute(attribute.value) + '"')
    .join("");
}

function publicPathFor(relativePath) {
  const normalized = relativePath.split(path.sep).join("/");
  if (normalized === "index.html") return "/";
  if (normalized.endsWith("/index.html")) return "/" + normalized.slice(0, -"/index.html".length);
  return "/" + normalized.slice(0, -".html".length);
}

function cleanPageUrl(value, currentPath) {
  const trimmed = String(value).trim();
  if (!trimmed || trimmed.startsWith("#") || /^(mailto|tel|javascript|data):/i.test(trimmed)) return value;
  let url;
  try {
    url = new URL(trimmed, "https://venus.invalid" + currentPath);
  } catch {
    return value;
  }
  if (url.origin !== "https://venus.invalid") return value;
  if (url.pathname === "/index.html") url.pathname = "/";
  else if (url.pathname.endsWith("/index.html")) url.pathname = url.pathname.slice(0, -"/index.html".length) || "/";
  else if (url.pathname.endsWith(".html")) url.pathname = url.pathname.slice(0, -".html".length) || "/";
  return url.pathname + url.search + url.hash;
}

function isPrivateLegacyPath(publicPath) {
  return /^\/(?:admin|account|verify)(?:\/|$)/i.test(publicPath);
}

const sourceFiles = listHtmlFiles(sourceRoot);
if (sourceFiles.length === 0) {
  throw new Error("No legacy Venus routes were found to prerender.");
}

for (const sourceFile of sourceFiles) {
  const relativePath = path.relative(sourceRoot, sourceFile);
  const publicPath = publicPathFor(relativePath);
  const source = readFileSync(sourceFile, "utf8");
  const document = new JSDOM(source, { url: "https://venus.invalid" + publicPath }).window.document;
  document.querySelectorAll("script").forEach((script) => script.remove());

  const pageCsp = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content") || "";
  // Legal pages set default-src 'none', so the React shell never loads. Their
  // own header, footer and main are the page, and legal.css styles main.
  const scriptLockedLegalPage = /(?:^|;)\s*default-src\s+'none'/i.test(pageCsp);

  if (!isPrivateLegacyPath(publicPath) && !scriptLockedLegalPage) {
    // Public pages share the React storefront navigation and photo-led hero.
    // Remove the legacy injection targets before prerendering to keep hydration
    // markup identical to LegacyPage's runtime transformation.
    document.querySelectorAll("#site-header, #site-footer").forEach((node) => node.remove());
    document.querySelectorAll("body > header, body > footer").forEach((node) => node.remove());
    document.querySelectorAll("main").forEach((main) => {
      const replacement = document.createElement("div");
      for (const attribute of Array.from(main.attributes)) replacement.setAttribute(attribute.name, attribute.value);
      replacement.innerHTML = main.innerHTML;
      main.replaceWith(replacement);
    });
    document.querySelectorAll(".page-hero").forEach((hero) => hero.classList.add("venus-storefront-hero"));
  }

  document.querySelectorAll("[href], [action], [formaction], [data-href]").forEach((element) => {
    for (const attribute of ["href", "action", "formaction", "data-href"]) {
      if (element.hasAttribute(attribute)) {
        element.setAttribute(attribute, cleanPageUrl(element.getAttribute(attribute), publicPath));
      }
    }
  });

  const renderedBody = renderToStaticMarkup(createElement(Fragment, null, parse(document.body.innerHTML, {
    replace(node) {
      if (!node.attribs) return;
      for (const [htmlName, reactName] of [["fetchpriority", "fetchPriority"], ["imagesrcset", "imageSrcSet"], ["imagesizes", "imageSizes"]]) {
        if (htmlName in node.attribs) {
          node.attribs[reactName] = node.attribs[htmlName];
          delete node.attribs[htmlName];
        }
      }
    },
  })));
  const root = '<div id="root" style="display:contents">' + renderedBody + "</div>";
  const htmlAttributes = serializeAttributes(document.documentElement);
  const bodyAttributes = serializeAttributes(document.body);
  const head = document.head.innerHTML + applicationResources;
  const output = "<!doctype html>\n<html" + htmlAttributes + "><head>" + head + "</head><body" + bodyAttributes + ">" + root + applicationScript + "</body></html>\n";

  const normalizedRelativePath = relativePath.split(path.sep).join("/");
  const outputRelative = normalizedRelativePath === "index.html" || normalizedRelativePath.endsWith("/index.html")
    ? normalizedRelativePath
    : normalizedRelativePath.slice(0, -".html".length) + "/index.html";
  const destination = path.join(outputRoot, outputRelative);
  mkdirSync(path.dirname(destination), { recursive: true });
  writeFileSync(destination, output, "utf8");
}

const legalRouteAliases = [
  ["legal/privacy/index.html", "privacy/index.html"],
  ["legal/terms/index.html", "terms/index.html"],
];

for (const [sourcePath, aliasPath] of legalRouteAliases) {
  const source = path.join(outputRoot, sourcePath);
  const destination = path.join(outputRoot, aliasPath);
  mkdirSync(path.dirname(destination), { recursive: true });
  writeFileSync(destination, readFileSync(source, "utf8"), "utf8");
}

console.log("Prerendered " + sourceFiles.length + " Venus routes with extensionless URLs and short legal aliases.");

const appRoutes = JSON.parse(readFileSync(path.resolve("src/app/routes.json"), "utf8"));
const supabaseOrigin = "https://xfaiafiftivdekhuqwnz.supabase.co";
// Venus City keeps its accounts and records in its own Supabase project. Only its page may talk to it.
const venusCityOrigin = "https://tfymvstmvnchbmiyanzp.supabase.co";
const contentSecurityPolicyFor = (routePath) => [
  "default-src 'self'",
  "script-src 'self' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://lh3.googleusercontent.com " + supabaseOrigin,
  "font-src 'self'",
  "connect-src 'self' " + supabaseOrigin + " wss://xfaiafiftivdekhuqwnz.supabase.co https://api.elevenlabs.io wss://api.elevenlabs.io" +
    (routePath === "/venus-city/world" ? " " + venusCityOrigin : ""),
  // Venus Cinema plays trailers in YouTube's no-cookie player. Other pages may only show frames from this site.
  "media-src 'self'" + (routePath === "/venus-city/world" ? " " + venusCityOrigin : ""), // approved advert videos
  "frame-src 'self'" + (routePath === "/venus-city/world" ? " https://www.youtube-nocookie.com" : ""),
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

function escapeHtml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const legacyOutputs = new Set(sourceFiles.map((file) => publicPathFor(path.relative(sourceRoot, file))));
// The React storefront intentionally replaces the legacy homepage at /.
legacyOutputs.delete("/");

for (const route of appRoutes) {
  if (!(route.path === "/" || /^\/[a-z0-9/-]+$/.test(route.path)) || route.path.includes("//")) {
    throw new Error("Invalid React route path in src/app/routes.json: " + route.path);
  }
  if (legacyOutputs.has(route.path)) {
    throw new Error("React route " + route.path + " would overwrite a legacy page of the same path.");
  }
  const head = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    '<meta name="theme-color" content="#3d7bff">',
    '<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>',
    '<link rel="preconnect" href="https://xfaiafiftivdekhuqwnz.supabase.co" crossorigin>',
    '<meta http-equiv="Content-Security-Policy" content="' + escapeHtml(contentSecurityPolicyFor(route.path)) + '">',
    '<meta name="referrer" content="strict-origin-when-cross-origin">',
    "<title>" + escapeHtml(route.title) + "</title>",
    '<meta name="description" content="' + escapeHtml(route.description) + '">',
    route.index ? "" : '<meta name="robots" content="noindex, nofollow">',
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="Venus Digital Solutions">',
    '<meta property="og:title" content="' + escapeHtml(route.title) + '">',
    '<meta property="og:description" content="' + escapeHtml(route.description) + '">',
    '<meta property="og:image" content="https://venuswork.co.ke/assets/img/a-1920.jpg">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="twitter:title" content="' + escapeHtml(route.title) + '">',
    '<meta name="twitter:description" content="' + escapeHtml(route.description) + '">',
    '<meta name="twitter:image" content="https://venuswork.co.ke/assets/img/a-1920.jpg">',
    '<link rel="icon" type="image/svg+xml" href="/assets/favicon.svg">',
    '<link rel="manifest" href="/assets/site.webmanifest">',
    '<script defer src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0" integrity="sha384-WNkkpSDVun++lc5olg6hk3UJoG6WIndnfdfLtjOTYBJYWqroRMUETn46wGgXAmM5" crossorigin="anonymous"></script>',
    '<script defer src="/assets/js/supabase-config.js"></script>',
    applicationResources,
  ].join("");
  const noscript =
    '<noscript><div style="max-width:560px;margin:64px auto;padding:0 20px;font:16px/1.6 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">' +
    "<h1>" + escapeHtml(route.title.replace(/ \|.*$/, "")) + "</h1>" +
    "<p>This part of Venus needs JavaScript. Please enable it, or browse our " +
    '<a href="/pages/digital-solutions">Digital Solutions</a> page and <a href="/pages/contact">contact us</a>.</p></div></noscript>';
  const output = '<!doctype html>\n<html lang="en"><head>' + head + '</head><body><div id="root"></div>' + noscript + applicationScript + "</body></html>\n";
  const destination = path.join(outputRoot, route.path === "/" ? "" : route.path.slice(1), "index.html");
  mkdirSync(path.dirname(destination), { recursive: true });
  writeFileSync(destination, output, "utf8");
}

console.log("Wrote " + appRoutes.length + " React route shells.");


// Render, Netlify, Cloudflare Pages and Vercel serve /404.html for unknown
// paths and keep the HTTP 404 status. The designed page lives at /404.
const designedNotFound = path.join(outputRoot, "404", "index.html");
writeFileSync(path.join(outputRoot, "404.html"), readFileSync(designedNotFound));
console.log("Wrote dist/404.html from the designed 404 page.");

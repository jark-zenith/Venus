import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const outputRoot = path.resolve("dist");
const fallbackOrigin = "https://venuswork.co.ke";
const configuredOrigin = process.env.SITE_ORIGIN?.trim() || fallbackOrigin;

if (!existsSync(outputRoot)) {
  throw new Error("The dist directory does not exist. Run the Vite build and prerender steps first.");
}

let siteUrl;
try {
  siteUrl = new URL(configuredOrigin);
} catch {
  throw new Error("SITE_ORIGIN must be a valid absolute URL, for example https://venus.co.ke.");
}

if (
  siteUrl.protocol !== "https:" ||
  siteUrl.username ||
  siteUrl.password ||
  siteUrl.pathname !== "/" ||
  siteUrl.search ||
  siteUrl.hash
) {
  throw new Error("SITE_ORIGIN must be an HTTPS origin only, without a path, query string, or fragment.");
}

const siteOrigin = siteUrl.origin;

const serviceNames = [
  "Website design and development",
  "Web apps and dashboards",
  "Android and iOS mobile app development",
  "E-commerce and M-Pesa and card payment integration",
  "UI/UX design",
  "Branding and logo design",
  "AI chatbots and workflow automation",
  "Digital marketing and SEO",
  "Cloud and DevOps",
  "Cybersecurity",
  "Networking and IT support"
];

const organizationSchema = {
  "@context": "https://schema.org",
  "@type": "Organization",
  "@id": siteOrigin + "/#organization",
  "name": "Venus Digital Solutions",
  "alternateName": "Venus",
  "url": siteOrigin + "/",
  "description": "Kenya-based digital solutions provider offering website design and development, web apps, mobile apps, e-commerce, UI/UX, branding, AI automation, digital marketing and SEO, cloud and DevOps, cybersecurity, networking and IT support.",
  "areaServed": {
    "@type": "Country",
    "name": "Kenya"
  },
  "hasOfferCatalog": {
    "@type": "OfferCatalog",
    "name": "Venus Digital Solutions services",
    "itemListElement": serviceNames.map((name) => ({
      "@type": "Offer",
      "itemOffered": {
        "@type": "Service",
        "name": name,
        "provider": { "@id": siteOrigin + "/#organization" }
      }
    }))
  }
};

const organizationSchemaTag = '<script type="application/ld+json" id="venus-organization-schema">' +
  JSON.stringify(organizationSchema).replace(/</g, "\\u003c") +
  "</script>";

const websiteSchemaTag = '<script type="application/ld+json" id="venus-website-schema">' +
  JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": siteOrigin + "/#website",
    "url": siteOrigin + "/",
    "name": "Venus Digital Solutions",
    "publisher": { "@id": siteOrigin + "/#organization" },
    "inLanguage": "en"
  }).replace(/</g, "\\u003c") +
  "</script>";

function listHtmlFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    return entry.isDirectory()
      ? listHtmlFiles(fullPath)
      : (entry.isFile() && entry.name.endsWith(".html") ? [fullPath] : []);
  });
}

function routeForFile(file) {
  const relativePath = path.relative(outputRoot, file).split(path.sep).join("/");
  if (relativePath === "index.html") return "/";
  if (!relativePath.endsWith("/index.html")) return null;
  return "/" + relativePath.slice(0, -"/index.html".length);
}

function escapeAttribute(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function upsertTag(html, pattern, replacement) {
  return pattern.test(html)
    ? html.replace(pattern, replacement)
    : html.replace("</head>", replacement + "</head>");
}

// Private or utility routes never appear in the sitemap or get canonical tags.
// React routes marked "index": false in src/app/routes.json (cart, checkout,
// sign-in, workspace and dashboards) are excluded alongside the legacy ones.
const appRoutes = JSON.parse(readFileSync(path.resolve("src/app/routes.json"), "utf8"));
const excludedRoutes = new Set([
  "/admin",
  "/account",
  "/verify",
  "/404",
  ...appRoutes.filter((route) => !route.index).map((route) => route.path),
]);
const htmlFiles = listHtmlFiles(outputRoot);
const publicRoutes = [...new Set(
  htmlFiles
    .map(routeForFile)
    .filter((route) => route && !excludedRoutes.has(route))
)].sort((a, b) => (a === "/" ? -1 : b === "/" ? 1 : a.localeCompare(b)));

if (!publicRoutes.includes("/")) {
  throw new Error("The generated website does not contain a public homepage.");
}

for (const file of htmlFiles) {
  const route = routeForFile(file);
  if (!route || excludedRoutes.has(route)) continue;

  const canonicalUrl = new URL(route, siteOrigin).href;
  let html = readFileSync(file, "utf8");

  html = upsertTag(
    html,
    /<script\b(?=[^>]*\bid=(["'])venus-organization-schema\1)[^>]*>[\s\S]*?<\/script>/i,
    organizationSchemaTag
  );
  if (route === "/") {
    html = upsertTag(
      html,
      /<script\b(?=[^>]*\bid=(["'])venus-website-schema\1)[^>]*>[\s\S]*?<\/script>/i,
      websiteSchemaTag
    );
  }

  html = upsertTag(
    html,
    /<link\b(?=[^>]*\brel=(["'])canonical\1)[^>]*>/i,
    '<link rel="canonical" href="' + escapeAttribute(canonicalUrl) + '">'
  );
  html = upsertTag(
    html,
    /<meta\b(?=[^>]*\bproperty=(["'])og:url\1)[^>]*>/i,
    '<meta property="og:url" content="' + escapeAttribute(canonicalUrl) + '">'
  );

  writeFileSync(file, html, "utf8");
}

const robots = [
  "User-agent: *",
  "Disallow: /admin",
  "Disallow: /account",
  "Disallow: /verify",
  "Disallow: /workspace",
  "Disallow: /checkout",
  "Disallow: /cart",
  "Allow: /",
  "",
  "Sitemap: " + siteOrigin + "/sitemap.xml",
  ""
].join("\n");

const sitemapEntries = publicRoutes.map((route) => {
  const url = new URL(route, siteOrigin).href;
  return "  <url><loc>" + escapeXml(url) + "</loc></url>";
});

const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...sitemapEntries,
  "</urlset>",
  ""
].join("\n");

const expires = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
const securityTxt = [
  "Contact: " + siteOrigin + "/pages/contact",
  "Expires: " + expires,
  "Preferred-Languages: en",
  "Canonical: " + siteOrigin + "/.well-known/security.txt",
  ""
].join("\n");

mkdirSync(path.join(outputRoot, ".well-known"), { recursive: true });
writeFileSync(path.join(outputRoot, "robots.txt"), robots, "utf8");
writeFileSync(path.join(outputRoot, "sitemap.xml"), sitemap, "utf8");
writeFileSync(path.join(outputRoot, ".well-known", "security.txt"), securityTxt, "utf8");

console.log("Generated canonical metadata, robots.txt, sitemap.xml and security.txt for " + siteOrigin + ".");
console.log("Included " + publicRoutes.length + " public routes in the sitemap.");

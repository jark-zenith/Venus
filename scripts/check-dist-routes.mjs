// Post-build smoke check for the files the production host must serve.
//
// The host (Render) serves dist/<route>/index.html for extensionless URLs and
// has no single-page-app fallback, so every legacy page, legal alias and React
// route has to exist as its own file. Run after `npm run build`:
//
//   node scripts/check-dist-routes.mjs
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const dist = path.resolve("dist");
const legacyRoot = path.resolve("src/legacy-pages");
const failures = [];
const fail = (message) => failures.push(message);

if (!existsSync(dist)) {
  console.error("dist/ does not exist. Run `npm run build` first.");
  process.exit(1);
}

function listFiles(directory, predicate) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return listFiles(fullPath, predicate);
    return entry.isFile() && predicate(entry.name) ? [fullPath] : [];
  });
}

function outputFor(publicPath) {
  return publicPath === "/" ? path.join(dist, "index.html") : path.join(dist, publicPath.slice(1), "index.html");
}

function escapeHtml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function isPrivateLegacyPath(publicPath) {
  return /^\/(?:admin|account|verify)(?:\/|$)/i.test(publicPath);
}

// 1. Legacy pages keep their prerendered, extensionless output.
const legacyPaths = listFiles(legacyRoot, (name) => name.endsWith(".html")).map((file) => {
  const relative = path.relative(legacyRoot, file).split(path.sep).join("/");
  if (relative === "index.html") return "/";
  if (relative.endsWith("/index.html")) return "/" + relative.slice(0, -"/index.html".length);
  return "/" + relative.slice(0, -".html".length);
});

for (const publicPath of [...legacyPaths.filter((publicPath) => publicPath !== "/"), "/privacy", "/terms"]) {
  const file = outputFor(publicPath);
  if (!existsSync(file)) {
    fail(`Missing legacy page ${publicPath} (${path.relative(dist, file)})`);
    continue;
  }
  const html = readFileSync(file, "utf8");
  if (!html.includes('<div id="root" style="display:contents">')) fail(`Legacy page ${publicPath} is not prerendered`);
  if (!/<script type="module"[^>]*src="\/assets\//.test(html)) fail(`Legacy page ${publicPath} has no application bundle`);

  if (!isPrivateLegacyPath(publicPath)) {
    if (html.includes('id="site-header"')) fail(`Public legacy page ${publicPath} still contains the old header mount`);
    if (html.includes('id="site-footer"')) fail(`Public legacy page ${publicPath} still contains the old footer mount`);
    const hasHero = /class="[^"]*\bpage-hero\b/.test(html);
    if (hasHero && !html.includes("venus-storefront-hero")) fail(`Public legacy page ${publicPath} has not adopted the storefront hero`);
    if (["/movie-shop", "/pages/about"].includes(publicPath) && !html.includes("venus-storefront-hero")) fail(`${publicPath} is missing the shared storefront hero`);
  }
}

// 2. Every React route has its own shell with metadata and security headers.
const appRoutes = JSON.parse(readFileSync(path.resolve("src/app/routes.json"), "utf8"));
for (const route of appRoutes) {
  const file = outputFor(route.path);
  if (!existsSync(file)) {
    fail(`Missing React route shell ${route.path}`);
    continue;
  }
  const html = readFileSync(file, "utf8");
  if (!html.includes('<div id="root"></div>')) fail(`${route.path}: empty #root mount point missing`);
  if (!html.includes(`<title>${escapeHtml(route.title)}</title>`)) fail(`${route.path}: title does not match routes.json`);
  if (!html.includes('http-equiv="Content-Security-Policy"')) fail(`${route.path}: Content-Security-Policy meta missing`);
  if (!html.includes('integrity="sha384-')) fail(`${route.path}: Supabase SDK is not integrity-pinned`);
  if (!/<script type="module"[^>]*src="\/assets\//.test(html)) fail(`${route.path}: application bundle missing`);
  const noindex = html.includes('<meta name="robots" content="noindex, nofollow">');
  if (route.index && noindex) fail(`${route.path}: indexable route is marked noindex`);
  if (!route.index && !noindex) fail(`${route.path}: private route is missing noindex`);
}

// 3. The sitemap lists indexable routes only; robots.txt keeps private areas out.
const sitemapFile = path.join(dist, "sitemap.xml");
const robotsFile = path.join(dist, "robots.txt");
if (!existsSync(sitemapFile) || !existsSync(robotsFile)) {
  fail("sitemap.xml or robots.txt was not generated");
} else {
  const sitemapPaths = new Set(
    [...readFileSync(sitemapFile, "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]).pathname),
  );
  for (const route of appRoutes) {
    if (route.index && !sitemapPaths.has(route.path)) fail(`sitemap.xml is missing ${route.path}`);
    if (!route.index && sitemapPaths.has(route.path)) fail(`sitemap.xml must not list ${route.path}`);
  }
  for (const privatePath of ["/admin", "/account", "/verify", "/404"]) {
    if (sitemapPaths.has(privatePath)) fail(`sitemap.xml must not list ${privatePath}`);
  }
  const robots = readFileSync(robotsFile, "utf8");
  for (const rule of ["/admin", "/account", "/workspace", "/checkout", "/cart"]) {
    if (!robots.includes(`Disallow: ${rule}\n`)) fail(`robots.txt does not disallow ${rule}`);
  }
}

// 4. No temporary placeholder pages ship.
const placeholderFiles = listFiles(path.resolve("src"), (name) => /\.(tsx?|html)$/.test(name)).filter((file) =>
  /data-placeholder|TEMPORARY PLACEHOLDER/.test(readFileSync(file, "utf8")),
);
for (const file of placeholderFiles) fail(`Placeholder left in ${path.relative(process.cwd(), file)}`);

// 5. Unknown URLs and /favicon.ico must resolve to real files the host can serve.
const notFoundPage = path.join(dist, "404.html");
const designedNotFound = path.join(dist, "404", "index.html");
if (!existsSync(designedNotFound)) fail("Missing designed 404 page (404/index.html)");
if (!existsSync(notFoundPage)) fail("Missing dist/404.html for host 404 responses");
else {
  const html = readFileSync(notFoundPage, "utf8");
  if (!html.includes("Page not found")) fail("dist/404.html is not the designed 404 page");
}
if (!existsSync(path.join(dist, "favicon.ico"))) fail("Missing dist/favicon.ico");

if (failures.length > 0) {
  console.error(`Route check failed (${failures.length}):\n- ` + failures.join("\n- "));
  process.exit(1);
}
console.log(
  `Route check passed: ${legacyPaths.length} legacy pages, 2 legal aliases and ${appRoutes.length} React routes are present, ` +
    "with one public navigation shell, consistent hero treatment, metadata, noindex rules, sitemap and robots.txt.",
);

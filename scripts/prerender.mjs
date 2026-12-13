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

  document.querySelectorAll("[href], [action], [formaction], [data-href]").forEach((element) => {
    for (const attribute of ["href", "action", "formaction", "data-href"]) {
      if (element.hasAttribute(attribute)) {
        element.setAttribute(attribute, cleanPageUrl(element.getAttribute(attribute), publicPath));
      }
    }
  });

  const renderedBody = renderToStaticMarkup(createElement(Fragment, null, parse(document.body.innerHTML)));
  const root = '<div id="root" style="display:contents">' + renderedBody + "</div>";
  const htmlAttributes = serializeAttributes(document.documentElement);
  const bodyAttributes = serializeAttributes(document.body);
  const head = document.head.innerHTML + applicationResources;
  const output = "<!doctype html>\n<html" + htmlAttributes + "><head>" + head + "</head><body" + bodyAttributes + ">" + root + applicationScript + "</body></html>\n";

  const normalizedRelativePath = relativePath.split(path.sep).join("/");
  const outputRelativePath = normalizedRelativePath === "index.html" || normalizedRelativePath.endsWith("/index.html")
    ? normalizedRelativePath
    : normalizedRelativePath.slice(0, -".html".length) + "/index.html";
  const destination = path.join(outputRoot, outputRelativePath);
  mkdirSync(path.dirname(destination), { recursive: true });
  writeFileSync(destination, output, "utf8");
}

// Publish short public aliases for the two primary legal documents.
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

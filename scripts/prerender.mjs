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

const sourceFiles = listHtmlFiles(sourceRoot);
if (sourceFiles.length === 0) {
  throw new Error("No legacy Venus routes were found to prerender.");
}

for (const sourceFile of sourceFiles) {
  const source = readFileSync(sourceFile, "utf8");
  const document = new JSDOM(source).window.document;
  document.querySelectorAll("script").forEach((script) => script.remove());

  const renderedBody = renderToStaticMarkup(createElement(Fragment, null, parse(document.body.innerHTML)));
  const root = '<div id="root" style="display:contents">' + renderedBody + "</div>";
  const htmlAttributes = serializeAttributes(document.documentElement);
  const bodyAttributes = serializeAttributes(document.body);
  const head = document.head.innerHTML + applicationResources;
  const output = "<!doctype html>\n<html" + htmlAttributes + "><head>" + head + "</head><body" + bodyAttributes + ">" + root + applicationScript + "</body></html>\n";

  const relativePath = path.relative(sourceRoot, sourceFile);
  const destination = path.join(outputRoot, relativePath);
  mkdirSync(path.dirname(destination), { recursive: true });
  writeFileSync(destination, output, "utf8");
}

console.log("Prerendered " + sourceFiles.length + " Venus routes with React.");

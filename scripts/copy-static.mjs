import { cpSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";

const output = path.resolve("dist");
mkdirSync(output, { recursive: true });

function copyIfPresent(source, destination) {
  if (!existsSync(source)) return;
  cpSync(source, destination, { recursive: true, force: true });
}

copyIfPresent(path.resolve("assets"), path.join(output, "assets"));
copyIfPresent(path.resolve("assets/favicon.ico"), path.join(output, "favicon.ico"));
// Venus City (Earth 3000): the city map used by /venus-city/world.
copyIfPresent(path.resolve("earth-3000/public/city"), path.join(output, "city"));
copyIfPresent(path.resolve(".well-known"), path.join(output, ".well-known"));
copyIfPresent(path.resolve("robots.txt"), path.join(output, "robots.txt"));
copyIfPresent(path.resolve("sitemap.xml"), path.join(output, "sitemap.xml"));
copyIfPresent(path.resolve("_headers"), path.join(output, "_headers"));

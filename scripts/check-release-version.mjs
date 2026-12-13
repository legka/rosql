import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tag = process.argv[2];
if (!tag) {
  console.error("Usage: node scripts/check-release-version.mjs vX.Y.Z");
  process.exit(2);
}

const tagged = tag.startsWith("v") ? tag.slice(1) : tag;
const source = fs.readFileSync(path.join(root, "src/version.ts"), "utf8");
const match = source.match(/^export const VERSION = "([^"]+)";$/m);
const version = match?.[1];
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;

if (!version || tagged !== version || tagged !== pkg) {
  console.error(`Tag ${tag} does not match src/version.ts (${version ?? "missing"}) and package.json (${pkg})`);
  process.exit(1);
}

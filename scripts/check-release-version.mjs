import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** True when CHANGELOG.md has a Keep a Changelog section for this version. */
function changelogMentions(changelog, version) {
  const escaped = String(version).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^## \\[${escaped}\\](?:\\s|$)`, "m").test(changelog);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tag = process.argv[2];
if (!tag) {
  console.error("Usage: node scripts/check-release-version.mjs vX.Y.Z [changelog]");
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

const changelogPath = process.argv[3] ?? path.join(root, "CHANGELOG.md");
let changelog;
try {
  changelog = fs.readFileSync(changelogPath, "utf8");
} catch {
  console.error(`CHANGELOG.md is missing (${changelogPath})`);
  process.exit(1);
}
if (!changelogMentions(changelog, tagged)) {
  console.error(`CHANGELOG.md does not mention ${tagged}`);
  process.exit(1);
}

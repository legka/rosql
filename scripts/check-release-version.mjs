import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Checks the Keep a Changelog section for this version.
 * The heading must be `## [version] - YYYY-MM-DD` and the section must hold at least one `-` entry.
 * Returns an error message, or null when the section is fit to release.
 */
function changelogProblem(changelog, version) {
  const escaped = String(version).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const heading = new RegExp(`^## \\[${escaped}\\](.*)$`, "m").exec(changelog);
  if (!heading || !/^(\s|$)/.test(heading[1])) return `CHANGELOG.md does not mention ${version}`;
  if (!/^ - \d{4}-\d{2}-\d{2}\s*$/.test(heading[1])) {
    return `CHANGELOG.md section ${version} is not dated: expected "## [${version}] - YYYY-MM-DD"`;
  }
  const rest = changelog.slice(heading.index + heading[0].length);
  const next = rest.search(/^## /m);
  const body = next === -1 ? rest : rest.slice(0, next);
  if (!/^- \S/m.test(body)) return `CHANGELOG.md section ${version} has no entries`;
  return null;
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
const problem = changelogProblem(changelog, tagged);
if (problem) {
  console.error(problem);
  process.exit(1);
}

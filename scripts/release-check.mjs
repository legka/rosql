import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Tag to check. Defaults to v plus the version in package.json. */
export function releaseTag(arg, packageVersion) {
  return arg ?? `v${packageVersion}`;
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit" });
  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function main() {
  const args = process.argv.slice(2);
  if (args.length > 1) {
    console.error("Usage: npm run release-check [-- vX.Y.Z]");
    process.exit(2);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const tag = releaseTag(args[0], pkg.version);
  console.log(`release-check ${tag}`);
  run(process.execPath, [path.join(root, "scripts/check-release-version.mjs"), tag]);
  run("npm", ["run", "lint"]);
  run("npm", ["test"]);
  run("npm", ["run", "build"]);
}

const entry = process.argv[1];
const invoked = entry !== undefined && import.meta.url === pathToFileURL(path.resolve(entry)).href;
if (invoked) main();

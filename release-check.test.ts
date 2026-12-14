import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { releaseTag } from "./scripts/release-check.mjs";

const script = path.resolve("scripts/release-check.mjs");
const version = JSON.parse(fs.readFileSync("package.json", "utf8")).version as string;

function fail(args: string[], env?: NodeJS.ProcessEnv, scriptPath = script) {
  try {
    execFileSync(process.execPath, [scriptPath, ...args], { encoding: "utf8", env });
  } catch (error) {
    return error as { status: number; stdout: string; stderr: string };
  }
  throw new Error("expected the release check to fail");
}

describe("release-check", () => {
  it("defaults the tag to v plus the package version", () => {
    expect(releaseTag(undefined, version)).toBe(`v${version}`);
    expect(releaseTag("v9.9.9", version)).toBe("v9.9.9");
  });

  it("stops before lint when the tag does not match", () => {
    const error = fail(["v0.0.0"]);
    expect(error.status).toBe(1);
    expect(error.stdout).toBe("release-check v0.0.0\n");
    expect(error.stderr).toMatch(/does not match src\/version\.ts/);
  });

  it("uses the package version when no tag is given, then runs the next step", () => {
    // A copy with a dated changelog, so the result does not depend on the repository's own CHANGELOG.md.
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-release-check-"));
    try {
      fs.mkdirSync(path.join(copy, "scripts"));
      fs.mkdirSync(path.join(copy, "src"));
      for (const file of ["scripts/release-check.mjs", "scripts/check-release-version.mjs", "src/version.ts", "package.json"]) {
        fs.copyFileSync(file, path.join(copy, file));
      }
      fs.writeFileSync(path.join(copy, "CHANGELOG.md"), `## [${version}] - 2026-01-01\n\n- A fix.\n`);
      const error = fail([], { ...process.env, PATH: "" }, path.join(copy, "scripts/release-check.mjs"));
      expect(error.stdout).toBe(`release-check v${version}\n`);
      expect(error.stderr).toMatch(/npm ENOENT/);
    } finally {
      fs.rmSync(copy, { recursive: true, force: true });
    }
  });

  it("rejects extra arguments", () => {
    const error = fail(["v0.0.0", "extra"]);
    expect(error.status).toBe(2);
    expect(error.stdout).toBe("");
    expect(error.stderr).toMatch(/Usage: npm run release-check/);
  });
});

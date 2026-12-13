import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { releaseTag } from "./scripts/release-check.mjs";

const script = path.resolve("scripts/release-check.mjs");
const version = JSON.parse(fs.readFileSync("package.json", "utf8")).version as string;

function fail(args: string[], env?: NodeJS.ProcessEnv) {
  try {
    execFileSync(process.execPath, [script, ...args], { encoding: "utf8", env });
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
    const error = fail([], { ...process.env, PATH: "" });
    expect(error.stdout).toBe(`release-check v${version}\n`);
    expect(error.stderr).toMatch(/npm ENOENT/);
  });

  it("rejects extra arguments", () => {
    const error = fail(["v0.0.0", "extra"]);
    expect(error.status).toBe(2);
    expect(error.stdout).toBe("");
    expect(error.stderr).toMatch(/Usage: npm run release-check/);
  });
});

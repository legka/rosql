import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const script = path.resolve("scripts/check-release-version.mjs");
const version = JSON.parse(fs.readFileSync("package.json", "utf8")).version as string;

function run(tag: string) {
  return execFileSync(process.execPath, [script, tag], { encoding: "utf8" });
}

describe("check-release-version", () => {
  it("accepts the tag that matches src/version.ts and package.json", () => {
    expect(run(`v${version}`)).toBe("");
  });

  it("rejects a tag for a different version", () => {
    expect(() => run("v0.0.0")).toThrow(/does not match src\/version\.ts/);
  });
});

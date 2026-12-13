import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const script = path.resolve("scripts/check-release-version.mjs");
const version = JSON.parse(fs.readFileSync("package.json", "utf8")).version as string;

function run(tag: string, changelog?: string) {
  const args = [script, tag];
  if (changelog !== undefined) args.push(changelog);
  return execFileSync(process.execPath, args, { encoding: "utf8" });
}

function writeChangelog(text: string): string {
  const file = path.join(os.tmpdir(), `rosql-changelog-${process.pid}-${Math.random().toString(16).slice(2)}.md`);
  fs.writeFileSync(file, text);
  return file;
}

describe("check-release-version", () => {
  it("accepts the tag that matches src/version.ts, package.json, and CHANGELOG.md", () => {
    expect(run(`v${version}`)).toBe("");
  });

  it("rejects a tag for a different version", () => {
    expect(() => run("v0.0.0")).toThrow(/does not match src\/version\.ts/);
  });

  it("rejects a matching tag when the changelog has no section for it", () => {
    const changelog = writeChangelog(`## [${version}.0] - 2026-01-01\n\nMentioned ${version} in prose only.\n`);
    try {
      expect(() => run(`v${version}`, changelog)).toThrow(new RegExp(`does not mention ${version.replace(/\./g, "\\.")}`));
    } finally {
      fs.rmSync(changelog, { force: true });
    }
  });

  it("accepts a matching tag when the changelog section names that version", () => {
    const changelog = writeChangelog(`## [${version}] - Unreleased\n`);
    try {
      expect(run(`v${version}`, changelog)).toBe("");
    } finally {
      fs.rmSync(changelog, { force: true });
    }
  });
});

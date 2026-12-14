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
  it("accepts the tag that matches src/version.ts, package.json, and a dated changelog section", () => {
    const changelog = writeChangelog(`## [${version}] - 2026-01-01\n\n### Fixed\n\n- A fix.\n`);
    try {
      expect(run(`v${version}`, changelog)).toBe("");
    } finally {
      fs.rmSync(changelog, { force: true });
    }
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

  it("rejects a section that is not dated", () => {
    const changelog = writeChangelog(`## [${version}] - Unreleased\n\n- A fix.\n`);
    try {
      expect(() => run(`v${version}`, changelog)).toThrow(/is not dated/);
    } finally {
      fs.rmSync(changelog, { force: true });
    }
  });

  it("rejects a dated section with no entries before the next release", () => {
    const changelog = writeChangelog(`## [${version}] - 2026-01-01\n\n### Fixed\n\n## [0.0.1] - 2025-01-01\n\n- Older entry.\n`);
    try {
      expect(() => run(`v${version}`, changelog)).toThrow(/has no entries/);
    } finally {
      fs.rmSync(changelog, { force: true });
    }
  });
});

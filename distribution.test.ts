import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeAll } from "vitest";

const root = path.resolve(import.meta.dirname);
const copyDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-bundles-"));
const serverBin = path.join(copyDir, "rosql-mcp");
const cliBin = path.join(copyDir, "rosql");

function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`,
    HOME: path.join(copyDir, "home"),
    NODE_PATH: "",
    ...extra,
  };
}

function assertNoMissingModule(text: string) {
  expect(text).not.toContain("MODULE_NOT_FOUND");
  expect(text).not.toContain("Cannot find module");
}

function run(bin: string, args: string[], env: NodeJS.ProcessEnv, stdin?: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd: copyDir, env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`timed out: ${path.basename(bin)} ${args.join(" ")}\n${stderr}`));
    }, 8000);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    if (stdin !== undefined) child.stdin.end(stdin);
    else child.stdin.end();
  });
}

beforeAll(() => {
  fs.mkdirSync(path.join(copyDir, "home"), { recursive: true });
  execFileSync("npm", ["run", "build"], { cwd: root, stdio: "inherit" });
  fs.copyFileSync(path.join(root, "dist/server.cjs"), serverBin);
  fs.copyFileSync(path.join(root, "dist/cli.cjs"), cliBin);
  fs.chmodSync(serverBin, 0o755);
  fs.chmodSync(cliBin, 0o755);
}, 60_000);

describe("self-contained bundles", () => {
  it("both files start with the node shebang and are executable", () => {
    for (const file of [serverBin, cliBin]) {
      const first = fs.readFileSync(file, "utf8").split("\n", 1)[0];
      expect(first).toBe("#!/usr/bin/env node");
      expect(fs.statSync(file).mode & 0o111).not.toBe(0);
    }
  });

  it("copied CLI help exits 0 without a missing module", async () => {
    const result = await run(cliBin, ["help"], cleanEnv());
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("list-schemas");
    assertNoMissingModule(result.stdout + result.stderr);
  });

  it("copied CLI prints the skill with no config file", async () => {
    const result = await run(cliBin, ["print-skill"], cleanEnv());
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(fs.readFileSync(path.join(root, "skills/rosql/SKILL.md"), "utf8"));
  });

  it("copied server answers initialize and leads with JSON", async () => {
    const init = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "copy-test", version: "0" },
      },
    });
    const child = spawn(serverBin, [], { cwd: copyDir, env: cleanEnv(), stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.stdin.end(`${init}\n`);
    const line = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(`no initialize response\nstdout=${stdout}\nstderr=${stderr}`));
      }, 8000);
      child.stdout.on("data", () => {
        const first = stdout.split(/\r?\n/).find((row) => row.trim().length > 0);
        if (first) {
          clearTimeout(timer);
          child.kill();
          resolve(first);
        }
      });
    });
    assertNoMissingModule(stdout + stderr);
    expect(() => JSON.parse(line)).not.toThrow();
    expect(JSON.parse(line).result.serverInfo.name).toBe("rosql-mcp");
    expect(JSON.parse(line).result.instructions).toContain("list_profiles");
  });

  it("copied server prints help and version without a config file and exits", async () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { version: string };
    const help = await run(serverBin, ["--help"], cleanEnv());
    expect(help.code).toBe(0);
    expect(help.stdout).toContain("rosql help config");
    expect(help.stdout).not.toContain("jsonrpc");
    const version = await run(serverBin, ["-V"], cleanEnv());
    expect(version.code).toBe(0);
    expect(version.stdout).toBe(`rosql-mcp ${pkg.version}\n`);
    const unknown = await run(serverBin, ["list-tables"], cleanEnv());
    expect(unknown.code).toBe(2);
    expect(unknown.stderr).toContain("Unknown argument");
  });

  it("copied CLI reaches mysql2 when the port is closed", async () => {
    const file = path.join(copyDir, "mysql.ini");
    fs.writeFileSync(file, "[default]\nhost = 127.0.0.1\nport = 1\nuser = nobody\npassword = x\n");
    const result = await run(cliBin, ["list-schemas"], cleanEnv({
      ROSQL_CONFIG: file,
    }));
    expect(result.code).toBe(1);
    assertNoMissingModule(result.stdout + result.stderr);
    expect(result.stderr).toMatch(/ECONNREFUSED|internal database error/i);
  });

  it("copied CLI reaches pg when the dialect is postgres", async () => {
    const file = path.join(copyDir, "pg.ini");
    fs.writeFileSync(file, "[default]\ndialect = postgres\nhost = 127.0.0.1\nport = 1\nuser = nobody\npassword = x\n");
    const result = await run(cliBin, ["list-schemas"], cleanEnv({
      ROSQL_CONFIG: file,
    }));
    expect(result.code).toBe(1);
    assertNoMissingModule(result.stdout + result.stderr);
    expect(result.stderr).toMatch(/ECONNREFUSED|internal database error/i);
  });
});

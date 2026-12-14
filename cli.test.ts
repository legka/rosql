import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

describe("rosql", () => {
  let createPool: ReturnType<typeof vi.fn>;
  let executeCli: (typeof import("./src/cli.js"))["executeCli"];
  let cliReadsStdin: (typeof import("./src/cli.js"))["cliReadsStdin"];
  let loadProjectEnv: (typeof import("./src/env.js"))["loadProjectEnv"];

  beforeEach(async () => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "test");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-cli-"));
    const file = path.join(dir, "config.ini");
    fs.writeFileSync(file, `[common]\ndefault_profile = default\n\n[default]\nhost = default-host\nuser = testuser\npassword = testpass\n\n[db1]\nhost = db1-host\nuser = db1user\n`);
    vi.stubEnv("ROSQL_CONFIG", file);
    createPool = vi.fn().mockImplementation((config: { host?: string }) => ({
      query: vi.fn().mockResolvedValue([[{ Database: config.host }], []]),
      end: vi.fn().mockResolvedValue(undefined),
      escapeId: (value: string) => `\`${value}\``,
      getConnection: vi.fn(),
    }));
    vi.doMock("mysql2/promise", () => ({ default: { createPool } }));
    ({ executeCli, cliReadsStdin } = await import("./src/cli.js"));
    ({ loadProjectEnv } = await import("./src/env.js"));
  });

  afterEach(() => {
    vi.doUnmock("mysql2/promise");
  });

  it("prints the package version and does not open a pool", async () => {
    const pkg = JSON.parse(fs.readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };
    const { VERSION } = await import("./src/version.js");
    expect(VERSION).toBe(pkg.version);
    for (const argv of [["version"], ["--version"], ["-V"]]) {
      const result = await executeCli(argv);
      expect(result.code).toBe(0);
      expect(result.stdout).toBe(`rosql ${pkg.version}\n`);
      expect(result.stderr).toBe("");
    }
    const extra = await executeCli(["version", "extra"]);
    expect(extra.code).toBe(2);
    expect(extra.stderr).toContain("version takes no arguments");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("lists profiles without a password or a pool", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-profiles-"));
    const file = path.join(dir, "config.ini");
    fs.writeFileSync(file, `[common]\ndefault_profile = local\n\n[local]\ntitle = Local MySQL\ndialect = mysql\nhost = db.local\npassword = super-secret\n\n[pg1]\ndialect = postgres\nhost = pg.internal\npassword_env = PG1_PASSWORD\n`);
    vi.stubEnv("ROSQL_CONFIG", file);
    vi.stubEnv("PG1_PASSWORD", "env-secret");
    const result = await executeCli(["profiles"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("local");
    expect(result.stdout).toContain("Local MySQL");
    expect(result.stdout).toContain("mysql");
    expect(result.stdout).toContain("db.local");
    expect(result.stdout).toContain("pg1");
    expect(result.stdout).toContain("postgres");
    expect(result.stdout).toContain("pg.internal");
    expect(result.stdout).toMatch(/local\s+Local MySQL\s+mysql\s+db\.local\s+yes/);
    expect(result.stdout).not.toContain("super-secret");
    expect(result.stdout).not.toContain("env-secret");
    expect(result.stdout).not.toContain("PG1_PASSWORD");
    expect(result.stderr).toBe("");
    expect(createPool).not.toHaveBeenCalled();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("logs the config file when --verbose is set and not the password", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const result = await executeCli(["profiles", "--verbose"]);
      expect(result.code).toBe(0);
      expect(result.stdout).not.toContain("testpass");
      const lines = err.mock.calls.map((call) => String(call[0]));
      expect(lines.some((line) => line.startsWith("rosql: config file:"))).toBe(true);
      expect(lines.join("\n")).not.toContain("testpass");
      expect(createPool).not.toHaveBeenCalled();
    } finally {
      delete process.env.ROSQL_VERBOSE;
    }
  });

  it("exits 2 when profiles has an argument", async () => {
    const result = await executeCli(["profiles", "extra"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("profiles takes no arguments");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("prints help on stdout and does not open a pool", async () => {
    const result = await executeCli(["help"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("show-databases");
    expect(result.stdout).toContain("[common]");
    expect(result.stdout).toContain("title");
    expect(result.stdout).toContain("max_rows");
    expect(result.stderr).toBe("");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("prints help for one command and does not open a pool", async () => {
    const result = await executeCli(["show-tables", "--help"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Usage: rosql show-tables <database>");
    expect(result.stdout).toContain("--connection");
    expect(result.stdout).not.toContain("[common]");
    expect(result.stderr).toBe("");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("accepts -h and help <command>", async () => {
    const short = await executeCli(["query", "-h"]);
    const topic = await executeCli(["help", "encrypt-password"]);
    expect(short.code).toBe(0);
    expect(short.stdout).toContain("Usage: rosql query <sql>");
    expect(short.stdout).not.toContain("[common]");
    expect(topic.code).toBe(0);
    expect(topic.stdout).toContain("--key-env");
    expect(topic.stdout).toContain("stdin");
    expect(topic.stdout).toContain("openssl rand -base64 32");
    expect(topic.stdout).toContain("password_encrypted");
    expect(topic.stdout).toContain("printf");
    expect(topic.stdout).toContain("Keep the key permanently");
    expect(topic.stdout).toContain(".env");
    expect(topic.stdout).toContain("ROSQL_ENV");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("does not run a command when --help follows its arguments", async () => {
    const result = await executeCli(["show-tables", "app", "--help"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Usage: rosql show-tables <database>");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("reads stdin for encrypt-password when a flag comes before the command", () => {
    expect(cliReadsStdin(["-v", "encrypt-password"])).toBe(true);
    expect(cliReadsStdin(["--key-env", "K", "encrypt-password"])).toBe(true);
    expect(cliReadsStdin(["--key-env=K", "encrypt-password"])).toBe(true);
    expect(cliReadsStdin(["-v", "query", "SELECT 1"])).toBe(false);
  });

  it("skips stdin when encrypt-password is asked for help", async () => {
    expect(cliReadsStdin(["encrypt-password"])).toBe(true);
    expect(cliReadsStdin(["encrypt-password", "--help"])).toBe(false);
    expect(cliReadsStdin(["encrypt-password", "-h"])).toBe(false);
    expect(cliReadsStdin(["-h", "encrypt-password"])).toBe(false);
    const result = await executeCli(["encrypt-password", "--help"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("stdin");
    expect(result.stderr).toBe("");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("exits 2 when --help names an unknown command", async () => {
    const result = await executeCli(["drop-database", "--help"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("Unknown command");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("uses the default profile when --connection is omitted", async () => {
    const result = await executeCli(["show-databases"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("default-host");
    expect(createPool).toHaveBeenCalledWith(expect.objectContaining({ host: "default-host" }));
  });

  it("passes --connection through to the tool", async () => {
    const result = await executeCli(["show-databases", "--connection", "db1"]);
    expect(result.code).toBe(0);
    expect(createPool).toHaveBeenCalledWith(expect.objectContaining({ host: "db1-host" }));
  });

  it("sends query SQL to run_select_query and returns the parameter error", async () => {
    const result = await executeCli(["query", "SELECT * FROM users"]);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("fully qualified");
  });

  it("exits 2 when show-tables has no database", async () => {
    const result = await executeCli(["show-tables"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("show-tables requires");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("exits 2 for an unknown command", async () => {
    const result = await executeCli(["drop-database"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("Unknown command");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("exits 1 for an unknown profile", async () => {
    const result = await executeCli(["show-databases", "-c", "missing"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('Unknown connection "missing"');
  });

  it("uses default_profile from the config file", async () => {
    const file = path.join(os.tmpdir(), `mcp-config-${process.pid}.ini`);
    fs.writeFileSync(file, "[common]\ndefault_profile = pg1\n\n[pg1]\nhost = file-host\nuser = file-user\n");
    vi.stubEnv("ROSQL_CONFIG", file);
    try {
      const result = await executeCli(["show-databases"]);
      expect(result.code).toBe(0);
      expect(createPool).toHaveBeenCalledWith(expect.objectContaining({ host: "file-host", user: "file-user" }));
    } finally {
      fs.unlinkSync(file);
    }
  });

  it("rejects connection common because that section is not a profile", async () => {
    const file = path.join(os.tmpdir(), `mcp-config-common-${process.pid}.ini`);
    fs.writeFileSync(file, "[common]\ndefault_profile = pg1\n\n[pg1]\nhost = file-host\n");
    vi.stubEnv("ROSQL_CONFIG", file);
    try {
      const result = await executeCli(["show-databases", "--connection", "common"]);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain('Unknown connection "common"');
    } finally {
      fs.unlinkSync(file);
    }
  });

  it("prints a password_encrypted token and does not open a pool", async () => {
    const { randomBytes } = await import("node:crypto");
    const key = randomBytes(32).toString("base64");
    vi.stubEnv("ROSQL_KEY", key);
    const result = await executeCli(["encrypt-password"], { stdin: "secret\n" });
    expect(result.code).toBe(0);
    expect(result.stdout.startsWith("v1:")).toBe(true);
    expect(createPool).not.toHaveBeenCalled();
  });

  it("does not write a dotenv status line to stdout", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    loadProjectEnv();
    expect(log).not.toHaveBeenCalled();
  });
});

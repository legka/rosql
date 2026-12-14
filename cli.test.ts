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
      query: vi.fn().mockResolvedValue([[{ name: config.host }], []]),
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

  it("prints the list_profiles JSON without a password or a pool", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rosql-profiles-"));
    const file = path.join(dir, "config.ini");
    fs.writeFileSync(file, `[common]\ndefault_profile = local\n\n[local]\ntitle = Local MySQL\ndescription = Laptop\ndialect = mysql\nhost = db.local\npassword = super-secret\n\n[pg1]\ndialect = postgres\nhost = pg.internal\npassword_env = PG1_PASSWORD\n`);
    vi.stubEnv("ROSQL_CONFIG", file);
    vi.stubEnv("PG1_PASSWORD", "env-secret");
    const result = await executeCli(["list-profiles"]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual([
      { name: "local", title: "Local MySQL", description: "Laptop", dialect: "mysql", host: "db.local", default: true },
      { name: "pg1", title: null, description: null, dialect: "postgres", host: "pg.internal", default: false },
    ]);
    const { handleCallTool } = await import("./src/tools.js");
    const tool = await handleCallTool({ method: "tools/call", params: { name: "list_profiles" } });
    expect(result.stdout).toBe(`${tool.content[0].text}\n`);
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
      const result = await executeCli(["list-profiles", "--verbose"]);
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

  it("exits 2 when list-profiles has an argument or --profile", async () => {
    const result = await executeCli(["list-profiles", "extra"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("list-profiles takes no arguments");
    const flagged = await executeCli(["list-profiles", "--profile", "db1"]);
    expect(flagged.code).toBe(2);
    expect(flagged.stderr).toContain("does not take --profile");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("prints grouped help with a summary per command and no config reference", async () => {
    const result = await executeCli(["help"]);
    expect(result.code).toBe(0);
    for (const group of ["Explore and query:", "Setup:", "Other:"]) expect(result.stdout).toContain(group);
    expect(result.stdout).toMatch(/list-tables <schema>\s+List the tables and views in a schema/);
    expect(result.stdout).toMatch(/describe-table <schema\.table>\s+Describe/);
    expect(result.stdout).toContain("--profile, -p");
    expect(result.stdout).toContain("rosql help config");
    expect(result.stdout).not.toContain("max_rows");
    expect(result.stdout).not.toContain("[common]");
    expect(result.stderr).toBe("");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("prints the config reference for help config", async () => {
    const result = await executeCli(["help", "config"]);
    expect(result.code).toBe(0);
    for (const text of ["[common]", "title", "max_rows", "~/.rosql", "password_encrypted"]) expect(result.stdout).toContain(text);
    expect(createPool).not.toHaveBeenCalled();
  });

  it("prints help for one command, naming its tool, and does not open a pool", async () => {
    const result = await executeCli(["list-tables", "--help"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Usage: rosql list-tables <schema> [--profile <name>]");
    expect(result.stdout).toContain("MCP tool: list_tables");
    expect(result.stdout).toContain("--profile");
    expect(result.stdout).not.toContain("[common]");
    expect(result.stderr).toBe("");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("accepts -h and help <command>", async () => {
    const short = await executeCli(["run-query", "-h"]);
    const topic = await executeCli(["help", "encrypt-password"]);
    expect(short.code).toBe(0);
    expect(short.stdout).toContain("Usage: rosql run-query [sql]");
    expect(short.stdout).toContain("run_query");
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
    const result = await executeCli(["list-tables", "app", "--help"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Usage: rosql list-tables <schema>");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("reads stdin for encrypt-password when a flag comes before the command", () => {
    expect(cliReadsStdin(["-v", "encrypt-password"])).toBe(true);
    expect(cliReadsStdin(["--key-env", "K", "encrypt-password"])).toBe(true);
    expect(cliReadsStdin(["--key-env=K", "encrypt-password"])).toBe(true);
    expect(cliReadsStdin(["-v", "run-query", "SELECT 1"])).toBe(false);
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
    const result = await executeCli(["drop-schema", "--help"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("Unknown command");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("uses the default profile when --profile is omitted", async () => {
    const result = await executeCli(["list-schemas"]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual([{ name: "default-host" }]);
    expect(createPool).toHaveBeenCalledWith(expect.objectContaining({ host: "default-host" }));
  });

  it("passes --profile through to the tool", async () => {
    const result = await executeCli(["list-schemas", "--profile", "db1"]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual([{ name: "db1-host" }]);
  });

  it("parses --profile, -p, and --profile= the same way", async () => {
    const { parseCliArgs } = await import("./src/cli.js");
    for (const argv of [["list-schemas", "--profile", "db1"], ["list-schemas", "-p", "db1"], ["list-schemas", "--profile=db1"]]) {
      const parsed = parseCliArgs(argv);
      expect(parsed.ok && parsed.invocation.profile).toBe("db1");
    }
  });

  it("exits 2 with a hint for the old --connection flag", async () => {
    for (const argv of [["list-schemas", "--connection", "db1"], ["list-schemas", "-c", "db1"], ["list-schemas", "--connection=db1"]]) {
      const result = await executeCli(argv);
      expect(result.code).toBe(2);
      expect(result.stderr).toContain("--connection was renamed to --profile");
    }
    expect(createPool).not.toHaveBeenCalled();
  });

  it("sends run-query SQL to run_query and returns the parameter error", async () => {
    const result = await executeCli(["run-query", "SELECT * FROM users"]);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("schema.table");
  });

  it("reads run-query SQL from stdin with no argument or -", async () => {
    expect(cliReadsStdin(["run-query"])).toBe(true);
    expect(cliReadsStdin(["run-query", "-"])).toBe(true);
    expect(cliReadsStdin(["run-query", "SELECT 1"])).toBe(false);
    expect(cliReadsStdin(["run-query", "--help"])).toBe(false);
    const result = await executeCli(["run-query", "-"], { stdin: "SELECT 'a;b' AS x FROM users\n" });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("schema.table");
  });

  it("runs the heredoc SQL from stdin unchanged", async () => {
    const seen: string[] = [];
    const conn = {
      query: vi.fn(async (sqlOrObj: string | { sql: string }) => {
        const sql = typeof sqlOrObj === "string" ? sqlOrObj : sqlOrObj.sql;
        seen.push(sql);
        if (sql.startsWith("EXPLAIN")) return [[{ type: "const", rows: 1 }], []];
        if (sql.startsWith("SELECT")) return [[{ x: "a;b" }], [{ name: "x" }]];
        return [[], []];
      }),
      release: vi.fn(),
    };
    createPool.mockImplementation(() => ({ query: vi.fn(), end: vi.fn().mockResolvedValue(undefined), getConnection: vi.fn().mockResolvedValue(conn) }));
    const sql = "SELECT 'a;b' AS x FROM app.users WHERE id = 1";
    const result = await executeCli(["run-query"], { stdin: `${sql}\n` });
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout).rows).toEqual([{ x: "a;b" }]);
    expect(seen.some((text) => text.includes("'a;b'") && text.startsWith("SELECT"))).toBe(true);
  });

  it("exits 2 when run-query gets empty stdin", async () => {
    const result = await executeCli(["run-query"], { stdin: "  \n" });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("run-query requires sql");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("exits 2 when list-tables has no schema", async () => {
    const result = await executeCli(["list-tables"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("list-tables requires <schema>");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("exits 2 for an unknown command", async () => {
    const result = await executeCli(["drop-schema"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("Unknown command");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("exits 1 for an unknown profile", async () => {
    const result = await executeCli(["list-schemas", "-p", "missing"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('Unknown profile "missing"');
  });

  it("uses default_profile from the config file", async () => {
    const file = path.join(os.tmpdir(), `mcp-config-${process.pid}.ini`);
    fs.writeFileSync(file, "[common]\ndefault_profile = pg1\n\n[pg1]\nhost = file-host\nuser = file-user\n");
    vi.stubEnv("ROSQL_CONFIG", file);
    try {
      const result = await executeCli(["list-schemas"]);
      expect(result.code).toBe(0);
      expect(createPool).toHaveBeenCalledWith(expect.objectContaining({ host: "file-host", user: "file-user" }));
    } finally {
      fs.unlinkSync(file);
    }
  });

  it("rejects profile common because that section is not a profile", async () => {
    const file = path.join(os.tmpdir(), `mcp-config-common-${process.pid}.ini`);
    fs.writeFileSync(file, "[common]\ndefault_profile = pg1\n\n[pg1]\nhost = file-host\n");
    vi.stubEnv("ROSQL_CONFIG", file);
    try {
      const result = await executeCli(["list-schemas", "--profile", "common"]);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain('Unknown profile "common"');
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

  it("prints the skill without reading the config", async () => {
    vi.stubEnv("ROSQL_CONFIG", "");
    const skill = fs.readFileSync(new URL("./skills/rosql/SKILL.md", import.meta.url), "utf8");
    const result = await executeCli(["print-skill"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(skill);
    expect((await executeCli(["print-skill", "extra"])).code).toBe(2);
    expect(createPool).not.toHaveBeenCalled();
  });

  it("embeds the current skill file", async () => {
    const skill = fs.readFileSync(new URL("./skills/rosql/SKILL.md", import.meta.url), "utf8");
    const { skillModule } = await import("./scripts/embed-skill.mjs");
    const embedded = fs.readFileSync(new URL("./src/skill-text.ts", import.meta.url), "utf8");
    expect(embedded, "run npm run build:skill").toBe(skillModule(skill));
  });

  it("does not write a dotenv status line to stdout", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    loadProjectEnv();
    expect(log).not.toHaveBeenCalled();
  });
});

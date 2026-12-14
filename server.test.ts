import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import fs from "fs";
import os from "os";
import path from "path";

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const writtenConfigs: string[] = [];

function useConfig(text: string) {
  const file = path.join(os.tmpdir(), `rosql-srv-${process.pid}-${writtenConfigs.length}-${Date.now()}.ini`);
  fs.writeFileSync(file, text);
  writtenConfigs.push(file);
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("ROSQL_CONFIG", file);
  return file;
}

afterEach(() => {
  for (const file of writtenConfigs) fs.rmSync(file, { force: true });
  writtenConfigs.length = 0;
});

const BASIC_PROFILE = `[default]
user = testuser
password = testpass
idle_timeout_ms = 30000
`;

describe("validateDatabaseName", () => {
  let validateDatabaseName: (typeof import("./src/validation.js"))["validateDatabaseName"];
  beforeAll(async () => { ({ validateDatabaseName } = await import("./src/validation.js")); });

  it("accepts valid names", () => {
    expect(validateDatabaseName("mydb")).toBeNull();
    expect(validateDatabaseName("my_db")).toBeNull();
    expect(validateDatabaseName("db123")).toBeNull();
    expect(validateDatabaseName("A")).toBeNull();
    expect(validateDatabaseName("a".repeat(64))).toBeNull();
  });

  it("rejects empty/undefined input", () => {
    expect(validateDatabaseName("")).toBe("Database name required");
    expect(validateDatabaseName(undefined as any)).toBe("Database name required");
  });

  it("rejects names that are too long", () => {
    expect(validateDatabaseName("a".repeat(65))).toBe("Database name too long");
  });

  it("rejects names with special characters", () => {
    expect(validateDatabaseName("my db")).toBe("Invalid database name");
    expect(validateDatabaseName("my;db")).toBe("Invalid database name");
    expect(validateDatabaseName("my`db")).toBe("Invalid database name");
    expect(validateDatabaseName("my'db")).toBe("Invalid database name");
    expect(validateDatabaseName("my\"db")).toBe("Invalid database name");
    expect(validateDatabaseName("my-db")).toBe("Invalid database name");
    expect(validateDatabaseName("my.db")).toBe("Invalid database name");
  });
});

describe("validateTableName", () => {
  let validateTableName: (typeof import("./src/validation.js"))["validateTableName"];
  beforeAll(async () => { ({ validateTableName } = await import("./src/validation.js")); });

  it("accepts bare table names", () => {
    expect(validateTableName("users")).toBeNull();
    expect(validateTableName("my_table")).toBeNull();
    expect(validateTableName("tbl")).toBeNull();
  });

  it("accepts schema.table format", () => {
    expect(validateTableName("mydb.users")).toBeNull();
    expect(validateTableName("db1.tbl2")).toBeNull();
    expect(validateTableName("a".repeat(63) + "." + "b".repeat(64))).toBeNull();
  });

  it("rejects empty/undefined input", () => {
    expect(validateTableName("")).toBe("Table name required");
    expect(validateTableName(undefined as any)).toBe("Table name required");
  });

  it("rejects names that are too long", () => {
    expect(validateTableName("a".repeat(129))).toBe("Table name too long");
  });

  it("rejects names with special characters", () => {
    expect(validateTableName("my table")).toBe("Invalid table name");
    expect(validateTableName("my`table")).toBe("Invalid table name");
    expect(validateTableName("my;table")).toBe("Invalid table name");
    expect(validateTableName("mydb!users")).toBe("Invalid table name");
  });

  it("rejects tables with more than one dot", () => {
    expect(validateTableName("a.b.c")).toBe("Invalid table name");
  });
});

describe("parseIdleTimeout", () => {
  let parseIdleTimeout: (typeof import("./src/config.js"))["parseIdleTimeout"];
  beforeAll(async () => { ({ parseIdleTimeout } = await import("./src/config.js")); });

  it("returns default 300000 for undefined", () => {
    expect(parseIdleTimeout(undefined)).toBe(300_000);
  });

  it("returns default for empty string", () => {
    expect(parseIdleTimeout("")).toBe(300_000);
  });

  it("returns default for non-numeric", () => {
    expect(parseIdleTimeout("NaN")).toBe(300_000);
    expect(parseIdleTimeout("hello")).toBe(300_000);
  });

  it("returns default for zero or negative", () => {
    expect(parseIdleTimeout("0")).toBe(300_000);
    expect(parseIdleTimeout("-100")).toBe(300_000);
  });

  it("enforces minimum of 10000", () => {
    expect(parseIdleTimeout("1")).toBe(10_000);
    expect(parseIdleTimeout("5000")).toBe(10_000);
    expect(parseIdleTimeout("9999")).toBe(10_000);
  });

  it("accepts valid values", () => {
    expect(parseIdleTimeout("30000")).toBe(30_000);
    expect(parseIdleTimeout("300000")).toBe(300_000);
  });
});

describe("parseConnectionLimit", () => {
  let parseConnectionLimit: (typeof import("./src/config.js"))["parseConnectionLimit"];
  beforeAll(async () => { ({ parseConnectionLimit } = await import("./src/config.js")); });

  it("returns default 3 for undefined", () => {
    expect(parseConnectionLimit(undefined)).toBe(3);
  });

  it("returns default for non-numeric", () => {
    expect(parseConnectionLimit("NaN")).toBe(3);
    expect(parseConnectionLimit("")).toBe(3);
  });

  it("returns default for zero or negative", () => {
    expect(parseConnectionLimit("0")).toBe(3);
    expect(parseConnectionLimit("-1")).toBe(3);
  });

  it("accepts valid positive values", () => {
    expect(parseConnectionLimit("1")).toBe(1);
    expect(parseConnectionLimit("10")).toBe(10);
  });

  it("caps at 100", () => {
    expect(parseConnectionLimit("100")).toBe(100);
    expect(parseConnectionLimit("101")).toBe(100);
    expect(parseConnectionLimit("99999")).toBe(100);
  });
});

describe("parseQueryLimits", () => {
  const limits: { name: string; parse: (raw: string | undefined) => number; fallback: number; cap: number; sample: number }[] = [];

  beforeAll(async () => {
    const mod = await import("./src/config.js");
    limits.push(
      { name: "max_rows", parse: mod.parseQueryMaxRows, fallback: 1000, cap: 100_000, sample: 500 },
      { name: "timeout_ms", parse: mod.parseQueryTimeoutMs, fallback: 30_000, cap: 300_000, sample: 15_000 },
      { name: "max_bytes", parse: mod.parseQueryMaxBytes, fallback: 1_048_576, cap: 10_485_760, sample: 2000 },
      { name: "max_length", parse: mod.parseQueryMaxLength, fallback: 16_384, cap: 1_048_576, sample: 8192 },
      { name: "max_explain_rows", parse: mod.parseQueryMaxExplainRows, fallback: 1_000_000, cap: 100_000_000, sample: 5000 },
      { name: "max_offset", parse: mod.parseQueryMaxOffset, fallback: 100_000, cap: 1_000_000, sample: 50_000 },
    );
  });

  it("uses the fallback for missing, empty, and non-positive input", () => {
    for (const limit of limits) {
      expect(limit.parse(undefined), limit.name).toBe(limit.fallback);
      expect(limit.parse(""), limit.name).toBe(limit.fallback);
      expect(limit.parse("abc"), limit.name).toBe(limit.fallback);
      expect(limit.parse("0"), limit.name).toBe(limit.fallback);
      expect(limit.parse("-1"), limit.name).toBe(limit.fallback);
      expect(limit.parse("Infinity"), limit.name).toBe(limit.fallback);
    }
  });

  it("keeps a value inside the cap and caps a larger one", () => {
    for (const limit of limits) {
      expect(limit.parse(String(limit.sample)), limit.name).toBe(limit.sample);
      expect(limit.parse(String(limit.cap)), limit.name).toBe(limit.cap);
      expect(limit.parse(String(limit.cap + 1)), limit.name).toBe(limit.cap);
    }
  });

  it("accepts only reject or warn for explain_mode", async () => {
    const { parseQueryExplainMode } = await import("./src/config.js");
    expect(parseQueryExplainMode(undefined)).toBe("reject");
    expect(parseQueryExplainMode("warn")).toBe("warn");
    expect(parseQueryExplainMode("other")).toBe("reject");
  });
});

describe("pool lifecycle with fake timers", () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    useConfig(BASIC_PROFILE);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("scheduleIdleClose sets a timer", async () => {
    const spy = vi.spyOn(globalThis, "setTimeout");
    const mod = await import("./src/pool.js");
    mod.scheduleIdleClose();
    expect(spy).toHaveBeenCalledWith(expect.any(Function), 30_000);
  });

  it("scheduleIdleClose caps timer at IDLE_MAX (86_400_000) for huge timeout values", async () => {
    useConfig(`[default]\nuser = testuser\npassword = testpass\nidle_timeout_ms = 90000000\n`);
    const spy = vi.spyOn(globalThis, "setTimeout");
    const mod = await import("./src/pool.js");
    mod.scheduleIdleClose();
    expect(spy).toHaveBeenCalledWith(expect.any(Function), 86_400_000);
  });

  it("scheduleIdleClose clears previous timer", async () => {
    const clearSpy = vi.spyOn(globalThis, "clearTimeout");
    const mod = await import("./src/pool.js");
    mod.scheduleIdleClose();
    mod.scheduleIdleClose();
    expect(clearSpy).toHaveBeenCalled();
  });

  it("getPool increments generation counter only on first call", async () => {
    const mod = await import("./src/pool.js");
    const gen = mod.getPoolStatus().generation;
    mod.getPool();
    expect(mod.getPoolStatus().generation).toBe(gen + 1);
    mod.getPool();
    expect(mod.getPoolStatus().generation).toBe(gen + 1); // reuse — no extra increment
  });

  it("logs the config file, profile, and pool open or close only when verbose", async () => {
    vi.resetModules();
    const file = useConfig(BASIC_PROFILE);
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const quiet = await import("./src/pool.js");
    quiet.getPool();
    expect(err.mock.calls.some((call) => String(call[0]).startsWith("rosql:"))).toBe(false);

    vi.resetModules();
    vi.stubEnv("ROSQL_VERBOSE", "1");
    err.mockClear();
    const mod = await import("./src/pool.js");
    mod.getPool();
    mod.getPool();
    vi.advanceTimersByTime(30_001);
    await vi.runAllTimersAsync();
    const lines = err.mock.calls.map((call) => String(call[0]));
    expect(lines.filter((line) => line.startsWith("rosql: config file:"))).toEqual([`rosql: config file: ${file}`]);
    expect(lines.filter((line) => line === "rosql: pool open: default")).toEqual(["rosql: pool open: default"]);
    expect(lines.filter((line) => line.startsWith("rosql: profile:"))).toHaveLength(2);
    expect(lines).toContain("rosql: pool close: default");
    expect(lines.join("\n")).not.toContain("testpass");
  });

  it("keeps using the parsed config after the file is removed", async () => {
    vi.resetModules();
    const file = useConfig(BASIC_PROFILE);
    const mod = await import("./src/pool.js");
    mod.getPool();
    fs.rmSync(file);
    expect(() => mod.getPool()).not.toThrow();
    expect(mod.getPoolStatus().active).toBe(true);
  });

  it("getPool returns the same pool and calls createPool once", async () => {
    vi.resetModules();
    const createPoolSpy = vi.fn().mockReturnValue({
      end: vi.fn().mockResolvedValue(undefined),
    });
    vi.doMock("mysql2/promise", () => ({ default: { createPool: createPoolSpy } }));
    useConfig(BASIC_PROFILE);
    const mod = await import("./src/pool.js");
    const p1 = mod.getPool();
    const p2 = mod.getPool();
    expect(p1).toBe(p2);
    expect(createPoolSpy).toHaveBeenCalledTimes(1);
    vi.doUnmock("mysql2/promise");
  });

  it("timer fired after idle closes pool", async () => {
    const mod = await import("./src/pool.js");
    mod.getPool();
    expect(mod.getPoolStatus().active).toBe(true);

    vi.advanceTimersByTime(30_001);
    await vi.runAllTimersAsync();
    expect(mod.getPoolStatus().active).toBe(false);
  });

  it("timer callback is a no-op when shuttingDown flag is true (shutdown race guard)", async () => {
    vi.resetModules();
    const endSpy = vi.fn().mockResolvedValue(undefined);
    vi.doMock("mysql2/promise", () => ({
      default: { createPool: () => ({ end: endSpy }) },
    }));
    useConfig(BASIC_PROFILE);
    const mod = await import("./src/pool.js");
    mod.getPool();
    await mod.shutdown(); // end() called once; pool set to null
    mod.scheduleIdleClose(); // arm new timer (simulates request racing with shutdown)
    vi.advanceTimersByTime(30_001);
    await vi.runAllTimersAsync();
    expect(endSpy).toHaveBeenCalledTimes(1); // stale timer must not call end() again
    vi.doUnmock("mysql2/promise");
  });

  it("generation counter prevents epoch-1 timer from closing epoch-2 pool", async () => {
    const spy = vi.spyOn(globalThis, "setTimeout");
    const mod = await import("./src/pool.js");

    // Epoch 1: create pool, capture its timer callback before it fires
    mod.getPool();
    const epoch1Cb = spy.mock.calls[spy.mock.calls.length - 1]?.[0] as () => void;
    expect(epoch1Cb).toBeDefined();
    expect(mod.getPoolStatus().generation).toBe(1);

    // Let epoch-1 timer fire naturally → pool closes
    vi.advanceTimersByTime(30_001);
    await vi.runAllTimersAsync();
    expect(mod.getPoolStatus().active).toBe(false);

    // Epoch 2: new pool created, generation advances
    mod.getPool();
    expect(mod.getPoolStatus().generation).toBe(2);

    // Fire epoch-1 callback as if clearTimeout hadn't worked
    epoch1Cb();

    // Pool must survive: gen(1) !== poolGeneration(2)
    expect(mod.getPoolStatus().active).toBe(true);
  });
});

describe("shutdown", () => {
  beforeEach(async () => {
    vi.resetModules();
    useConfig(BASIC_PROFILE);
  });

  it("clears idle timer and nulls pool", async () => {
    const mod = await import("./src/pool.js");
    mod.getPool();
    expect(mod.getPoolStatus().active).toBe(true);

    await mod.shutdown();
    expect(mod.getPoolStatus().active).toBe(false);
  });

  it("getPool throws after shutdown - shutdown is final", async () => {
    const mod = await import("./src/pool.js");
    mod.getPool();
    await mod.shutdown();
    expect(() => mod.getPool()).toThrow("Server is shutting down");
  });

  it("is idempotent - second call is no-op", async () => {
    const mod = await import("./src/pool.js");
    mod.getPool();
    await mod.shutdown();
    expect(mod.getPoolStatus().active).toBe(false);

    await mod.shutdown();
    expect(mod.getPoolStatus().active).toBe(false);
  });
});

describe("dotenv.config with missing env file", () => {
  it("loads when ROSQL_ENV names a missing file", async () => {
    vi.resetModules();
    vi.stubEnv("ROSQL_ENV", "/tmp/does-not-exist-mcp-server.env");
    vi.stubEnv("NODE_ENV", "test");
    const { loadProjectEnv } = await import("./src/env.js");
    expect(() => loadProjectEnv()).not.toThrow();
  });
});

describe("tool handler", () => {
  let mockQuery: ReturnType<typeof vi.fn>;
  let mockRelease: ReturnType<typeof vi.fn>;
  let handleCallTool: (typeof import("./src/server.js"))["handleCallTool"];

  beforeEach(async () => {
    vi.resetModules();
    mockQuery = vi.fn();
    mockRelease = vi.fn();
    const mockConnection = {
      query: mockQuery,
      release: mockRelease,
    };
    const mockPool = {
      query: mockQuery,
      getConnection: vi.fn().mockResolvedValue(mockConnection),
      end: vi.fn().mockResolvedValue(undefined),
      escapeId: vi.fn((s: string) => `\`${s}\``),
    };
    vi.doMock("mysql2/promise", () => ({
      default: { createPool: () => mockPool },
    }));
    useConfig(BASIC_PROFILE);
    const mod = await import("./src/server.js");
    handleCallTool = mod.handleCallTool;
  });

  afterEach(() => {
    vi.doUnmock("mysql2/promise");
  });

  it("show_databases returns serialised rows", async () => {
    mockQuery.mockResolvedValue([[{ Database: "mydb" }], []]);
    const result = await handleCallTool({
      method: "tools/call",
      params: { name: "show_databases" },
    } as any);
    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toContain("mydb");
  });

  it("show_tables queries correct SQL for valid database", async () => {
    mockQuery.mockResolvedValue([[{ Tables_in_mydb: "users" }], []]);
    const result = await handleCallTool({
      method: "tools/call",
      params: { name: "show_tables", arguments: { database: "mydb" } },
    } as any);
    expect(mockQuery).toHaveBeenCalledWith("SHOW TABLES FROM `mydb`");
    expect(result.content[0].text).toContain("users");
  });

  it("show_tables throws InvalidParams for invalid database name", async () => {
    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "show_tables", arguments: { database: "" } },
      } as any)
    ).rejects.toThrow(McpError);
    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "show_tables", arguments: { database: "bad name!" } },
      } as any)
    ).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
  });

  it("show_tables throws InvalidParams when arguments is absent", async () => {
    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "show_tables" },
      } as any)
    ).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
  });

  it("show_tables throws InvalidParams when database is not a string", async () => {
    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "show_tables", arguments: { database: 42 } },
      } as any)
    ).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
  });

  it("show_create_table queries correct SQL for bare table name", async () => {
    mockQuery.mockResolvedValue([[{ "Create Table": "CREATE TABLE users ()" }], []]);
    const result = await handleCallTool({
      method: "tools/call",
      params: { name: "show_create_table", arguments: { table: "users" } },
    } as any);
    expect(mockQuery).toHaveBeenCalledWith("SHOW CREATE TABLE `users`");
    expect(result.content[0].text).toContain("Create Table");
  });

  it("show_create_table quotes both parts of database.table format", async () => {
    mockQuery.mockResolvedValue([[{}], []]);
    await handleCallTool({
      method: "tools/call",
      params: { name: "show_create_table", arguments: { table: "mydb.users" } },
    } as any);
    expect(mockQuery).toHaveBeenCalledWith("SHOW CREATE TABLE `mydb`.`users`");
  });

  it("show_create_table throws InvalidParams for invalid table name", async () => {
    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "show_create_table", arguments: { table: "" } },
      } as any)
    ).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
  });

  it("show_create_table throws InvalidParams when arguments is absent", async () => {
    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "show_create_table" },
      } as any)
    ).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
  });

  it("show_create_table throws InvalidParams when table is not a string", async () => {
    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "show_create_table", arguments: { table: null } },
      } as any)
    ).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
  });

  it("unknown tool throws MethodNotFound", async () => {
    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "no_such_tool" },
      } as any)
    ).rejects.toMatchObject({ code: ErrorCode.MethodNotFound });
  });

  it("db.query error returns isError response", async () => {
    mockQuery.mockRejectedValue(new Error("connection refused"));
    const result = await handleCallTool({
      method: "tools/call",
      params: { name: "show_databases" },
    } as any);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe("An internal database error occurred");
  });

  it("db.query error logs only error.message, not full error object", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockQuery.mockRejectedValue(new Error("connection refused"));
    await handleCallTool({
      method: "tools/call",
      params: { name: "show_databases" },
    } as any);
    expect(errSpy).toHaveBeenCalledWith("Database error:", "connection refused");
    expect(errSpy).not.toHaveBeenCalledWith("Database error:", expect.objectContaining({ message: expect.any(String) }));
  });

  it("run_select_query runs happy path successfully", async () => {
    mockQuery.mockImplementation(async (sqlOrObj) => {
      const sql = typeof sqlOrObj === "string" ? sqlOrObj : sqlOrObj.sql;
      if (sql.startsWith("EXPLAIN")) {
        return [[{ type: "index", rows: 10 }], []];
      }
      if (sql.startsWith("SELECT")) {
        return [[{ id: 42, email: "u@example.com" }], [{ name: "id" }, { name: "email" }]];
      }
      return [[], []];
    });

    const result = await handleCallTool({
      method: "tools/call",
      params: { name: "run_select_query", arguments: { sql: "SELECT id, email FROM app.users" } },
    } as any);

    expect(result.isError).toBeUndefined();
    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.rows).toEqual([{ id: 42, email: "u@example.com" }]);
    expect(parsed.meta.rowCount).toBe(1);
    expect(parsed.meta.truncated).toBe(false);
    expect(parsed.meta.columns).toEqual(["id", "email"]);
    expect(parsed.meta.explain.estimatedRowsExamined).toBe(10);
    expect(parsed.meta.explain.preflight).toBe("ok");
  });

  it("run_select_query rejects invalid query input", async () => {
    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "run_select_query", arguments: { sql: "DELETE FROM app.users" } },
      } as any)
    ).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
  });

  it("run_select_query throws InvalidParams when sql is not a string", async () => {
    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "run_select_query", arguments: { sql: 42 } },
      } as any)
    ).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
  });

  it("run_select_query throws InvalidParams when sql is missing", async () => {
    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "run_select_query", arguments: {} },
      } as any)
    ).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
  });

  it("run_select_query rejects unqualified table at handler level", async () => {
    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "run_select_query", arguments: { sql: "SELECT * FROM users" } },
      } as any)
    ).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
  });

  it("run_select_query rejects when EXPLAIN detects full table scan in reject mode", async () => {
    mockQuery.mockImplementation(async (sqlOrObj) => {
      const sql = typeof sqlOrObj === "string" ? sqlOrObj : sqlOrObj.sql;
      if (sql.startsWith("EXPLAIN")) {
        return [[{ type: "ALL", rows: 50 }], []];
      }
      return [[], []];
    });

    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "run_select_query", arguments: { sql: "SELECT * FROM app.users" } },
      } as any)
    ).rejects.toMatchObject({ code: ErrorCode.InvalidParams });
  });

  it("run_select_query warns instead of rejecting in warn mode", async () => {
    useConfig(`${BASIC_PROFILE}explain_mode = warn\n`);
    mockQuery.mockImplementation(async (sqlOrObj) => {
      const sql = typeof sqlOrObj === "string" ? sqlOrObj : sqlOrObj.sql;
      if (sql.startsWith("EXPLAIN")) {
        return [[{ type: "ALL", rows: 50 }], []];
      }
      if (sql.startsWith("SELECT")) {
        return [[{ id: 1 }], [{ name: "id" }]];
      }
      return [[], []];
    });

    const result = await handleCallTool({
      method: "tools/call",
      params: { name: "run_select_query", arguments: { sql: "SELECT * FROM app.users" } },
    } as any);

    expect(result.isError).toBeUndefined();
    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.meta.explain.preflight).toBe("warning");
    expect(parsed.meta.explain.warnings).toContain("full table scan detected");
  });

  it("run_select_query sets truncated and row_limit when result matches maxRows", async () => {
    useConfig(`${BASIC_PROFILE}max_rows = 2\n`);
    mockQuery.mockImplementation(async (sqlOrObj) => {
      const sql = typeof sqlOrObj === "string" ? sqlOrObj : sqlOrObj.sql;
      if (sql.startsWith("EXPLAIN")) {
        return [[{ type: "index", rows: 2 }], []];
      }
      if (sql.startsWith("SELECT")) {
        return [[{ id: 1 }, { id: 2 }], [{ name: "id" }]];
      }
      return [[], []];
    });

    const result = await handleCallTool({
      method: "tools/call",
      params: { name: "run_select_query", arguments: { sql: "SELECT id FROM app.users" } },
    } as any);

    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.meta.truncated).toBe(true);
    expect(parsed.meta.truncatedReason).toBe("row_limit");
    expect(parsed.meta.rowCount).toBe(2);
  });

  it("run_select_query truncates by byte limit", async () => {
    useConfig(`${BASIC_PROFILE}max_bytes = 200\n`);
    mockQuery.mockImplementation(async (sqlOrObj) => {
      const sql = typeof sqlOrObj === "string" ? sqlOrObj : sqlOrObj.sql;
      if (sql.startsWith("EXPLAIN")) {
        return [[{ type: "index", rows: 5 }], []];
      }
      if (sql.startsWith("SELECT")) {
        // Return rows that would exceed 100 bytes when serialised
        return [
          [{ id: 1, data: "aaaa" }, { id: 2, data: "bbbb" }, { id: 3, data: "cccc" }],
          [{ name: "id" }, { name: "data" }],
        ];
      }
      return [[], []];
    });

    const result = await handleCallTool({
      method: "tools/call",
      params: { name: "run_select_query", arguments: { sql: "SELECT id, data FROM app.users" } },
    } as any);

    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.meta.truncated).toBe(true);
    expect(parsed.meta.truncatedReason).toBe("byte_limit");
    expect(parsed.meta.rowCount).toBeLessThan(3);
    expect(Buffer.byteLength(result.content[0].text, "utf8")).toBeLessThanOrEqual(200);
  });

  it("run_select_query enforces byte limit using UTF-8 byte length", async () => {
    useConfig(`${BASIC_PROFILE}max_bytes = 230\n`);
    mockQuery.mockImplementation(async (sqlOrObj) => {
      const sql = typeof sqlOrObj === "string" ? sqlOrObj : sqlOrObj.sql;
      if (sql.startsWith("EXPLAIN")) {
        return [[{ type: "index", rows: 5 }], []];
      }
      if (sql.startsWith("SELECT")) {
        return [
          [{ label: "😀😀😀😀😀" }, { label: "😀😀😀😀😀" }, { label: "😀😀😀😀😀" }],
          [{ name: "label" }],
        ];
      }
      return [[], []];
    });

    const result = await handleCallTool({
      method: "tools/call",
      params: { name: "run_select_query", arguments: { sql: "SELECT label FROM app.users" } },
    } as any);

    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.meta.truncated).toBe(true);
    expect(parsed.meta.truncatedReason).toBe("byte_limit");
    expect(Buffer.byteLength(result.content[0].text, "utf8")).toBeLessThanOrEqual(230);
  });

  it("run_select_query throws InternalError when even 0 rows + metadata exceeds byte limit", async () => {
    useConfig(`${BASIC_PROFILE}max_bytes = 50\n`);
    mockQuery.mockImplementation(async (sqlOrObj) => {
      const sql = typeof sqlOrObj === "string" ? sqlOrObj : sqlOrObj.sql;
      if (sql.startsWith("EXPLAIN")) {
        return [[{ type: "index", rows: 5 }], []];
      }
      if (sql.startsWith("SELECT")) {
        return [[], []];
      }
      return [[], []];
    });

    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "run_select_query", arguments: { sql: "SELECT id FROM app.users" } },
      } as any)
    ).rejects.toThrow(/Response metadata size.*exceeds maximum allowed size/);
  });

  it("run_select_query handles query timeout as isError", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockQuery.mockImplementation(async (sqlOrObj) => {
      const sql = typeof sqlOrObj === "string" ? sqlOrObj : sqlOrObj.sql;
      if (sql.startsWith("EXPLAIN")) {
        return [[{ type: "index", rows: 1 }], []];
      }
      if (sql.startsWith("SELECT") || (sqlOrObj && sqlOrObj.sql)) {
        throw new Error("Query timeout");
      }
      return [[], []];
    });

    const result = await handleCallTool({
      method: "tools/call",
      params: { name: "run_select_query", arguments: { sql: "SELECT * FROM app.users" } },
    } as any);

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe("An internal database error occurred");
  });

  it("run_select_query applies timeout to EXPLAIN preflight", async () => {
    useConfig(`${BASIC_PROFILE}timeout_ms = 12345\n`);
    mockQuery.mockImplementation(async (sqlOrObj) => {
      const sql = typeof sqlOrObj === "string" ? sqlOrObj : sqlOrObj.sql;
      if (sql.startsWith("EXPLAIN")) {
        return [[{ type: "index", rows: 1 }], []];
      }
      if (sql.startsWith("SELECT")) {
        return [[{ id: 1 }], [{ name: "id" }]];
      }
      return [[], []];
    });

    await handleCallTool({
      method: "tools/call",
      params: { name: "run_select_query", arguments: { sql: "SELECT id FROM app.users" } },
    } as any);

    expect(mockQuery).toHaveBeenNthCalledWith(3, {
      sql: "EXPLAIN SELECT `id` FROM `app`.`users` LIMIT 1000",
      timeout: 12345,
    });
  });

  it("run_select_query executes correct lifecycle calls and order in happy path", async () => {
    mockQuery.mockImplementation(async (sqlOrObj) => {
      const sql = typeof sqlOrObj === "string" ? sqlOrObj : sqlOrObj.sql;
      if (sql.startsWith("EXPLAIN")) {
        return [[{ type: "index", rows: 10 }], []];
      }
      if (sql.startsWith("SELECT")) {
        return [[{ id: 42 }], [{ name: "id" }]];
      }
      return [[], []];
    });

    await handleCallTool({
      method: "tools/call",
      params: { name: "run_select_query", arguments: { sql: "SELECT id FROM app.users" } },
    } as any);

    expect(mockQuery).toHaveBeenNthCalledWith(1, "SET SESSION transaction_read_only = 1");
    expect(mockQuery).toHaveBeenNthCalledWith(2, "START TRANSACTION READ ONLY");
    expect(mockQuery).toHaveBeenNthCalledWith(3, { sql: "EXPLAIN SELECT `id` FROM `app`.`users` LIMIT 1000", timeout: 30000 });
    expect(mockQuery).toHaveBeenNthCalledWith(4, { sql: "SELECT `id` FROM `app`.`users` LIMIT 1000", timeout: 30000 });
    expect(mockQuery).toHaveBeenNthCalledWith(5, "COMMIT");
    expect(mockQuery).toHaveBeenNthCalledWith(6, "SET SESSION transaction_read_only = 0");
    expect(mockRelease).toHaveBeenCalledTimes(1);
  });

  it("run_select_query executes ROLLBACK and releases connection on query failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockQuery.mockImplementation(async (sqlOrObj) => {
      const sql = typeof sqlOrObj === "string" ? sqlOrObj : sqlOrObj.sql;
      if (sql.startsWith("EXPLAIN")) {
        return [[{ type: "index", rows: 10 }], []];
      }
      if (sql.startsWith("SELECT") || (sqlOrObj && sqlOrObj.sql)) {
        throw new Error("Simulated query execution error");
      }
      return [[], []];
    });

    const result = await handleCallTool({
      method: "tools/call",
      params: { name: "run_select_query", arguments: { sql: "SELECT id FROM app.users" } },
    } as any);

    expect(result.isError).toBe(true);

    expect(mockQuery).toHaveBeenNthCalledWith(1, "SET SESSION transaction_read_only = 1");
    expect(mockQuery).toHaveBeenNthCalledWith(2, "START TRANSACTION READ ONLY");
    expect(mockQuery).toHaveBeenNthCalledWith(3, { sql: "EXPLAIN SELECT `id` FROM `app`.`users` LIMIT 1000", timeout: 30000 });
    expect(mockQuery).toHaveBeenNthCalledWith(4, { sql: "SELECT `id` FROM `app`.`users` LIMIT 1000", timeout: 30000 });
    expect(mockQuery).toHaveBeenNthCalledWith(5, "ROLLBACK");
    expect(mockQuery).toHaveBeenNthCalledWith(6, "SET SESSION transaction_read_only = 0");
    expect(mockRelease).toHaveBeenCalledTimes(1);
  });
});

const NAMED_PROFILES = `[common]
default_profile = default

[default]
host = default-host
user = testuser
password = testpass
idle_timeout_ms = 30000

[db1]
host = db1-host
user = db1user
idle_timeout_ms = 10000
`;

describe("named connection pools", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    useConfig(NAMED_PROFILES);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock("mysql2/promise");
  });

  function mockPools() {
    const ends: ReturnType<typeof vi.fn>[] = [];
    const createPool = vi.fn().mockImplementation(() => {
      const end = vi.fn().mockResolvedValue(undefined);
      ends.push(end);
      return { end };
    });
    vi.doMock("mysql2/promise", () => ({ default: { createPool } }));
    return { createPool, ends };
  }

  it("opens one pool per profile", async () => {
    const { createPool } = mockPools();
    const mod = await import("./src/pool.js");
    const fallback = mod.getPool();
    const named = mod.getPool("DB1");
    expect(fallback).not.toBe(named);
    expect(createPool).toHaveBeenCalledTimes(2);
    expect(createPool).toHaveBeenNthCalledWith(1, expect.objectContaining({ host: "default-host", user: "testuser" }));
    expect(createPool).toHaveBeenNthCalledWith(2, expect.objectContaining({ host: "db1-host", user: "db1user" }));
  });

  it("idle-closes only the profile whose timer fired", async () => {
    mockPools();
    const mod = await import("./src/pool.js");
    mod.getPool();
    mod.getPool("db1");
    await vi.advanceTimersByTimeAsync(10_001);
    expect(mod.getPoolStatus("db1").active).toBe(false);
    expect(mod.getPoolStatus().active).toBe(true);
  });

  it("shutdown closes every pool and rejects later access", async () => {
    const { ends } = mockPools();
    const mod = await import("./src/pool.js");
    mod.getPool();
    mod.getPool("db1");
    await mod.shutdown();
    expect(ends[0]).toHaveBeenCalledTimes(1);
    expect(ends[1]).toHaveBeenCalledTimes(1);
    expect(mod.getPoolStatus().active).toBe(false);
    expect(mod.getPoolStatus("db1").active).toBe(false);
    expect(() => mod.getPool()).toThrow("Server is shutting down");
    expect(() => mod.getPool("db1")).toThrow("Server is shutting down");
  });

  it("lists profiles without opening a pool", async () => {
    const { createPool } = mockPools();
    const mod = await import("./src/pool.js");
    expect(mod.listProfiles().map((profile) => [profile.name, profile.default])).toEqual([
      ["default", true],
      ["db1", false],
    ]);
    expect(createPool).not.toHaveBeenCalled();
    expect(mod.getPoolStatus().active).toBe(false);
    expect(mod.getPoolStatus("db1").active).toBe(false);
  });

  it("lists the first parse after the config file changes", async () => {
    mockPools();
    const mod = await import("./src/pool.js");
    expect(mod.listProfiles()).toHaveLength(2);
    fs.writeFileSync(process.env.ROSQL_CONFIG!, "[other]\nhost = other-host\n");
    expect(mod.listProfiles().map((profile) => profile.name)).toEqual(["default", "db1"]);
    expect(() => mod.getPool("other")).toThrow(/Unknown connection "other"/);
  });

  it("does not open a pool when no config file is present", async () => {
    vi.stubEnv("ROSQL_CONFIG", "");
    const { createPool } = mockPools();
    const mod = await import("./src/pool.js");
    expect(() => mod.getPool()).toThrow("No config file found");
    expect(createPool).not.toHaveBeenCalled();
  });
});

describe("tool connection argument", () => {
  let createPool: ReturnType<typeof vi.fn>;
  let handleCallTool: (typeof import("./src/server.js"))["handleCallTool"];

  beforeEach(async () => {
    vi.resetModules();
    createPool = vi.fn().mockReturnValue({
      query: vi.fn().mockResolvedValue([[{ Database: "mydb" }], []]),
      getConnection: vi.fn(),
      end: vi.fn().mockResolvedValue(undefined),
      escapeId: (value: string) => `\`${value}\``,
    });
    vi.doMock("mysql2/promise", () => ({ default: { createPool } }));
    useConfig(NAMED_PROFILES);
    const mod = await import("./src/server.js");
    handleCallTool = mod.handleCallTool;
  });

  afterEach(() => {
    vi.doUnmock("mysql2/promise");
  });

  it("uses the default profile when connection is omitted", async () => {
    await handleCallTool({
      method: "tools/call",
      params: { name: "show_databases" },
    } as any);
    expect(createPool).toHaveBeenCalledWith(expect.objectContaining({ host: "default-host" }));
  });

  it("uses the named profile when connection is set", async () => {
    await handleCallTool({
      method: "tools/call",
      params: { name: "show_databases", arguments: { connection: "db1" } },
    } as any);
    expect(createPool).toHaveBeenCalledWith(expect.objectContaining({ host: "db1-host", user: "db1user" }));
  });

  it("rejects an unknown connection and lists known profiles", async () => {
    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "show_databases", arguments: { connection: "missing" } },
      } as any)
    ).rejects.toThrow(/Unknown connection "missing"[\s\S]*default, db1/);
    expect(createPool).not.toHaveBeenCalled();
  });

  it("rejects a non-string connection", async () => {
    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "show_databases", arguments: { connection: 1 } },
      } as any)
    ).rejects.toThrow(/connection must be a string/);
  });

  it("opens a pg pool for a postgres profile and does not call mysql.createPool", async () => {
    vi.resetModules();
    const createPool = vi.fn();
    vi.doMock("mysql2/promise", () => ({ default: { createPool } }));
    const on = vi.fn();
    const Pool = vi.fn(function Pool(this: { end: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn>; connect: ReturnType<typeof vi.fn>; on: typeof on }) {
      this.end = vi.fn().mockResolvedValue(undefined);
      this.query = vi.fn();
      this.connect = vi.fn();
      this.on = on;
    });
    vi.doMock("pg", () => ({ default: { Pool, escapeIdentifier: (value: string) => `"${value}"` } }));
    useConfig(`[default]\ndialect = postgres\nhost = pg-host\nuser = pguser\n`);
    const mod = await import("./src/pool.js");
    const pool = mod.getPool();
    expect(pool.dialect).toBe("postgres");
    expect(createPool).not.toHaveBeenCalled();
    expect(Pool).toHaveBeenCalledWith(expect.objectContaining({
      host: "pg-host",
      port: 5432,
      database: "postgres",
      user: "pguser",
    }));
    // An idle client that loses its connection makes pg emit 'error'. A listener keeps the process alive.
    expect(on).toHaveBeenCalledWith("error", expect.any(Function));
    const onError = on.mock.calls.find((call) => call[0] === "error")![1] as (e: Error) => void;
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => onError(new Error("terminating connection due to administrator command"))).not.toThrow();
    expect(consoleError).toHaveBeenCalledWith("postgres pool error (default):", "terminating connection due to administrator command");
    consoleError.mockRestore();
    vi.doUnmock("mysql2/promise");
    vi.doUnmock("pg");
  });

  it("rejects a missing config file without opening a pool", async () => {
    vi.stubEnv("ROSQL_CONFIG", "");
    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "show_databases" },
      } as any)
    ).rejects.toThrow(/No config file found/);
    expect(createPool).not.toHaveBeenCalled();
  });
});

describe("list_profiles tool", () => {
  let createPool: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    createPool = vi.fn().mockReturnValue({ end: vi.fn().mockResolvedValue(undefined) });
    vi.doMock("mysql2/promise", () => ({ default: { createPool } }));
  });

  afterEach(() => {
    vi.doUnmock("mysql2/promise");
  });

  async function callListProfiles(args?: Record<string, unknown>) {
    const mod = await import("./src/server.js");
    return mod.handleCallTool({
      method: "tools/call",
      params: { name: "list_profiles", ...(args ? { arguments: args } : {}) },
    } as any);
  }

  it("is in the tool list with no arguments", async () => {
    const { TOOL_DEFINITIONS } = await import("./src/tools.js");
    const tool = TOOL_DEFINITIONS.find((item) => item.name === "list_profiles");
    expect(tool?.inputSchema).toEqual({ type: "object", properties: {} });
  });

  it("returns every profile, marks the default, and opens no pool", async () => {
    useConfig(`[common]
default_profile = pg1

[local]
host = db.local
user = mcp_user
password = local-secret

[pg1]
title = App Postgres
description = Production app database
dialect = postgres
host = pg.internal
port = 6543
database = app
password = pg-secret
`);
    const result = await callListProfiles();
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text)).toEqual([
      { name: "local", title: null, description: null, dialect: "mysql", host: "db.local", default: false },
      { name: "pg1", title: "App Postgres", description: "Production app database", dialect: "postgres", host: "pg.internal", default: true },
    ]);
    expect(result.content[0].text).not.toContain("secret");
    expect(result.content[0].text).not.toContain("mcp_user");
    expect(result.content[0].text).not.toContain("6543");
    expect(createPool).not.toHaveBeenCalled();
  });

  it("ignores a connection argument of any type", async () => {
    useConfig(NAMED_PROFILES);
    for (const connection of ["missing", 1]) {
      const result = await callListProfiles({ connection });
      expect(JSON.parse(result.content[0].text).map((profile: { name: string }) => profile.name)).toEqual(["default", "db1"]);
    }
    expect(createPool).not.toHaveBeenCalled();
  });

  it("fails as InvalidParams when no config file is found", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("ROSQL_CONFIG", "");
    const error = await callListProfiles().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(McpError);
    expect((error as McpError).code).toBe(ErrorCode.InvalidParams);
    expect((error as McpError).message).toContain("No config file found");
  });
});

describe("postgres tools", () => {
  let query: ReturnType<typeof vi.fn>;
  let connectQuery: ReturnType<typeof vi.fn>;
  let handleCallTool: (typeof import("./src/server.js"))["handleCallTool"];

  beforeEach(async () => {
    vi.resetModules();
    query = vi.fn().mockResolvedValue({ rows: [{ schema: "app" }], fields: [] });
    connectQuery = vi.fn();
    const client = { query: connectQuery, release: vi.fn() };
    const Pool = vi.fn(function Pool(this: { query: typeof query; connect: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn>; on: ReturnType<typeof vi.fn> }) {
      this.query = query;
      this.connect = vi.fn().mockResolvedValue(client);
      this.end = vi.fn().mockResolvedValue(undefined);
      this.on = vi.fn();
    });
    vi.doMock("pg", () => ({ default: { Pool, escapeIdentifier: (value: string) => `"${value}"` } }));
    useConfig(`[default]\ndialect = postgres\nhost = pg-host\nuser = pguser\npassword = pgpass\n`);
    const mod = await import("./src/server.js");
    handleCallTool = mod.handleCallTool;
  });

  afterEach(() => {
    vi.doUnmock("pg");
  });

  it("lists schemas instead of running SHOW DATABASES", async () => {
    const result = await handleCallTool({
      method: "tools/call",
      params: { name: "show_databases" },
    } as any);
    const sql = query.mock.calls[0][0] as string;
    expect(sql).toContain("pg_catalog.pg_namespace");
    expect(sql).not.toContain("SHOW DATABASES");
    expect(result.content[0].text).toContain("app");
  });

  it("lists relations in the schema named by database", async () => {
    query.mockResolvedValue({ rows: [{ table_name: "users" }], fields: [] });
    await handleCallTool({
      method: "tools/call",
      params: { name: "show_tables", arguments: { database: "app" } },
    } as any);
    expect(query.mock.calls[0][0]).toContain("n.nspname = $1");
    expect(query.mock.calls[0][0]).not.toContain("'app'");
    expect(query.mock.calls[0][1]).toEqual(["app"]);
  });

  it("binds schema and table for show_create_table", async () => {
    query.mockResolvedValue({ rows: [{ "Create Table": "CREATE TABLE app.users ();" }], fields: [] });
    await handleCallTool({
      method: "tools/call",
      params: { name: "show_create_table", arguments: { table: "app.users" } },
    } as any);
    const sql = query.mock.calls[0][0] as string;
    expect(sql).toContain("n.nspname = $1 AND c.relname = $2");
    expect(sql).not.toContain("'app'");
    expect(sql).not.toContain("'users'");
    expect(query.mock.calls[0][1]).toEqual(["app", "users"]);
  });

  it("requires schema.table for show_create_table", async () => {
    await expect(
      handleCallTool({
        method: "tools/call",
        params: { name: "show_create_table", arguments: { table: "users" } },
      } as any)
    ).rejects.toThrow(/schema\.table/);
    expect(query).not.toHaveBeenCalled();
  });

  it("runs a qualified select inside a read-only transaction and JSON explain", async () => {
    connectQuery.mockImplementation(async (sql: string) => {
      if (sql.startsWith("EXPLAIN")) {
        return {
          rows: [{ "QUERY PLAN": [{ Plan: { "Node Type": "Index Scan", "Plan Rows": 1, Plans: [] } }] }],
          fields: [],
        };
      }
      if (sql.startsWith("SELECT")) {
        return { rows: [{ id: 1 }], fields: [{ name: "id" }] };
      }
      return { rows: [], fields: [] };
    });
    const result = await handleCallTool({
      method: "tools/call",
      params: { name: "run_select_query", arguments: { sql: "SELECT id FROM app.users" } },
    } as any);
    const calls = connectQuery.mock.calls.map((call) => String(call[0]));
    expect(calls[0]).toBe("BEGIN READ ONLY");
    expect(calls[1]).toMatch(/^SET LOCAL statement_timeout = /);
    expect(calls[2]).toBe("SAVEPOINT rosql_preflight");
    expect(calls[3].startsWith("EXPLAIN (FORMAT JSON) ")).toBe(true);
    expect(calls[3]).not.toContain("ANALYZE");
    expect(calls).not.toContain("ROLLBACK TO SAVEPOINT rosql_preflight");
    expect(calls).toContain("COMMIT");
    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toContain('"id"');
  });

  it("rolls back to the savepoint and still runs the select when EXPLAIN fails in warn mode", async () => {
    vi.resetModules();
    useConfig(`[default]\ndialect = postgres\nhost = pg-host\nuser = pguser\npassword = pgpass\nexplain_mode = warn\n`);
    ({ handleCallTool } = await import("./src/server.js"));
    // Like Postgres: after a failed statement, everything but a rollback fails until the transaction recovers.
    let aborted = false;
    connectQuery.mockImplementation(async (sql: string) => {
      if (sql.startsWith("ROLLBACK")) {
        aborted = false;
        return { rows: [], fields: [] };
      }
      if (aborted) throw new Error("current transaction is aborted, commands ignored until end of transaction block");
      if (sql.startsWith("EXPLAIN")) {
        aborted = true;
        throw new Error("EXPLAIN failed");
      }
      if (sql.startsWith("SELECT")) return { rows: [{ id: 1 }], fields: [{ name: "id" }] };
      return { rows: [], fields: [] };
    });
    const result = await handleCallTool({
      method: "tools/call",
      params: { name: "run_select_query", arguments: { sql: "SELECT id FROM app.users" } },
    } as any);
    const calls = connectQuery.mock.calls.map((call) => String(call[0]));
    expect(calls.indexOf("ROLLBACK TO SAVEPOINT rosql_preflight")).toBeGreaterThan(calls.indexOf("SAVEPOINT rosql_preflight"));
    expect(calls).toContain("COMMIT");
    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toContain('"id"');
    expect(result.content[0].text).toContain("preflight explain failed");
  });
});

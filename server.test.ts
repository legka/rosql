import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import fs from "fs";
import os from "os";
import path from "path";

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("validateDatabaseName", () => {
  it("accepts valid names", async () => {
    const { validateDatabaseName } = await import("./server.js");
    expect(validateDatabaseName("mydb")).toBeNull();
    expect(validateDatabaseName("my_db")).toBeNull();
    expect(validateDatabaseName("db123")).toBeNull();
    expect(validateDatabaseName("A")).toBeNull();
    expect(validateDatabaseName("a".repeat(64))).toBeNull();
  });

  it("rejects empty/undefined input", async () => {
    const { validateDatabaseName } = await import("./server.js");
    expect(validateDatabaseName("")).toBe("Database name required");
    expect(validateDatabaseName(undefined as any)).toBe("Database name required");
  });

  it("rejects names that are too long", async () => {
    const { validateDatabaseName } = await import("./server.js");
    expect(validateDatabaseName("a".repeat(65))).toBe("Database name too long");
  });

  it("rejects names with special characters", async () => {
    const { validateDatabaseName } = await import("./server.js");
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
  it("accepts bare table names", async () => {
    const { validateTableName } = await import("./server.js");
    expect(validateTableName("users")).toBeNull();
    expect(validateTableName("my_table")).toBeNull();
    expect(validateTableName("tbl")).toBeNull();
  });

  it("accepts schema.table format", async () => {
    const { validateTableName } = await import("./server.js");
    expect(validateTableName("mydb.users")).toBeNull();
    expect(validateTableName("db1.tbl2")).toBeNull();
    expect(validateTableName("a".repeat(63) + "." + "b".repeat(64))).toBeNull();
  });

  it("rejects empty/undefined input", async () => {
    const { validateTableName } = await import("./server.js");
    expect(validateTableName("")).toBe("Table name required");
    expect(validateTableName(undefined as any)).toBe("Table name required");
  });

  it("rejects names that are too long", async () => {
    const { validateTableName } = await import("./server.js");
    expect(validateTableName("a".repeat(129))).toBe("Table name too long");
  });

  it("rejects names with special characters", async () => {
    const { validateTableName } = await import("./server.js");
    expect(validateTableName("my table")).toBe("Invalid table name");
    expect(validateTableName("my`table")).toBe("Invalid table name");
    expect(validateTableName("my;table")).toBe("Invalid table name");
    expect(validateTableName("mydb!users")).toBe("Invalid table name");
  });

  it("rejects tables with more than one dot", async () => {
    const { validateTableName } = await import("./server.js");
    expect(validateTableName("a.b.c")).toBe("Invalid table name");
  });
});

describe("parseIdleTimeout", () => {
  it("returns default 300000 for undefined", async () => {
    const { parseIdleTimeout } = await import("./server.js");
    expect(parseIdleTimeout(undefined)).toBe(300_000);
  });

  it("returns default for empty string", async () => {
    const { parseIdleTimeout } = await import("./server.js");
    expect(parseIdleTimeout("")).toBe(300_000);
  });

  it("returns default for non-numeric", async () => {
    const { parseIdleTimeout } = await import("./server.js");
    expect(parseIdleTimeout("NaN")).toBe(300_000);
    expect(parseIdleTimeout("hello")).toBe(300_000);
  });

  it("returns default for zero or negative", async () => {
    const { parseIdleTimeout } = await import("./server.js");
    expect(parseIdleTimeout("0")).toBe(300_000);
    expect(parseIdleTimeout("-100")).toBe(300_000);
  });

  it("enforces minimum of 10000", async () => {
    const { parseIdleTimeout } = await import("./server.js");
    expect(parseIdleTimeout("1")).toBe(10_000);
    expect(parseIdleTimeout("5000")).toBe(10_000);
    expect(parseIdleTimeout("9999")).toBe(10_000);
  });

  it("accepts valid values", async () => {
    const { parseIdleTimeout } = await import("./server.js");
    expect(parseIdleTimeout("30000")).toBe(30_000);
    expect(parseIdleTimeout("300000")).toBe(300_000);
  });
});

describe("parseConnectionLimit", () => {
  it("returns default 3 for undefined", async () => {
    const { parseConnectionLimit } = await import("./server.js");
    expect(parseConnectionLimit(undefined)).toBe(3);
  });

  it("returns default for non-numeric", async () => {
    const { parseConnectionLimit } = await import("./server.js");
    expect(parseConnectionLimit("NaN")).toBe(3);
    expect(parseConnectionLimit("")).toBe(3);
  });

  it("returns default for zero or negative", async () => {
    const { parseConnectionLimit } = await import("./server.js");
    expect(parseConnectionLimit("0")).toBe(3);
    expect(parseConnectionLimit("-1")).toBe(3);
  });

  it("accepts valid positive values", async () => {
    const { parseConnectionLimit } = await import("./server.js");
    expect(parseConnectionLimit("1")).toBe(1);
    expect(parseConnectionLimit("10")).toBe(10);
  });

  it("caps at 100", async () => {
    const { parseConnectionLimit } = await import("./server.js");
    expect(parseConnectionLimit("100")).toBe(100);
    expect(parseConnectionLimit("101")).toBe(100);
    expect(parseConnectionLimit("99999")).toBe(100);
  });
});

describe("buildSslConfig", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns undefined when MYSQL_SSL is not set", async () => {
    const { buildSslConfig } = await import("./server.js");
    expect(buildSslConfig()).toBeUndefined();
  });

  it("returns undefined when MYSQL_SSL is not 'true'", async () => {
    vi.stubEnv("MYSQL_SSL", "false");
    const { buildSslConfig } = await import("./server.js");
    expect(buildSslConfig()).toBeUndefined();
  });

  it("returns ssl object with rejectUnauthorized true by default", async () => {
    vi.stubEnv("MYSQL_SSL", "true");
    const { buildSslConfig } = await import("./server.js");
    const ssl = buildSslConfig() as any;
    expect(ssl).toBeDefined();
    expect(ssl.rejectUnauthorized).toBe(true);
    expect(ssl.ca).toBeUndefined();
  });

  it("emits warning when no CA and rejectUnauthorized is true", async () => {
    vi.stubEnv("MYSQL_SSL", "true");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { buildSslConfig } = await import("./server.js");
    buildSslConfig();
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("NOT verified"));
  });

  it("reads CA file when MYSQL_SSL_CA is set", async () => {
    const tmpCa = path.join(os.tmpdir(), "test-ca.pem");
    fs.writeFileSync(tmpCa, "fake-cert-content");
    try {
      vi.stubEnv("MYSQL_SSL", "true");
      vi.stubEnv("MYSQL_SSL_CA", tmpCa);
      const { buildSslConfig } = await import("./server.js");
      const ssl = buildSslConfig() as any;
      expect(ssl.ca.toString()).toBe("fake-cert-content");
      expect(ssl.rejectUnauthorized).toBe(true);
    } finally {
      fs.unlinkSync(tmpCa);
    }
  });

  it("sets rejectUnauthorized false when MYSQL_SSL_REJECT_UNAUTHORIZED=false", async () => {
    vi.stubEnv("MYSQL_SSL", "true");
    vi.stubEnv("MYSQL_SSL_REJECT_UNAUTHORIZED", "false");
    const { buildSslConfig } = await import("./server.js");
    const ssl = buildSslConfig() as any;
    expect(ssl.rejectUnauthorized).toBe(false);
  });

  it("does not warn when MYSQL_SSL_REJECT_UNAUTHORIZED is false", async () => {
    vi.stubEnv("MYSQL_SSL", "true");
    vi.stubEnv("MYSQL_SSL_REJECT_UNAUTHORIZED", "false");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { buildSslConfig } = await import("./server.js");
    buildSslConfig();
    expect(errSpy).not.toHaveBeenCalled();
  });
});

describe("pool lifecycle with fake timers", () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("MYSQL_USER", "testuser");
    vi.stubEnv("MYSQL_PASSWORD", "testpass");
    vi.stubEnv("MYSQL_IDLE_TIMEOUT_MS", "30000");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("scheduleIdleClose sets a timer", async () => {
    const spy = vi.spyOn(globalThis, "setTimeout");
    const mod = await import("./server.js");
    mod.scheduleIdleClose();
    expect(spy).toHaveBeenCalledWith(expect.any(Function), 30_000);
  });

  it("scheduleIdleClose clears previous timer", async () => {
    const clearSpy = vi.spyOn(globalThis, "clearTimeout");
    const mod = await import("./server.js");
    mod.scheduleIdleClose();
    mod.scheduleIdleClose();
    expect(clearSpy).toHaveBeenCalled();
  });

  it("getPool increments generation counter only on first call", async () => {
    const mod = await import("./server.js");
    const gen = mod.poolGeneration;
    mod.getPool();
    expect(mod.poolGeneration).toBe(gen + 1);
    mod.getPool();
    expect(mod.poolGeneration).toBe(gen + 1); // reuse — no extra increment
  });

  it("getPool returns the same pool and calls createPool once", async () => {
    vi.resetModules();
    const createPoolSpy = vi.fn().mockReturnValue({
      end: vi.fn().mockResolvedValue(undefined),
    });
    vi.doMock("mysql2/promise", () => ({ default: { createPool: createPoolSpy } }));
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("MYSQL_USER", "testuser");
    vi.stubEnv("MYSQL_PASSWORD", "testpass");
    const mod = await import("./server.js");
    const p1 = mod.getPool();
    const p2 = mod.getPool();
    expect(p1).toBe(p2);
    expect(createPoolSpy).toHaveBeenCalledTimes(1);
    vi.doUnmock("mysql2/promise");
  });

  it("timer fired after idle closes pool", async () => {
    const mod = await import("./server.js");
    mod.getPool();
    expect(mod.pool).not.toBeNull();

    vi.advanceTimersByTime(30_001);
    await vi.runAllTimersAsync();
    expect(mod.pool).toBeNull();
  });

  it("generation counter prevents epoch-1 timer from closing epoch-2 pool", async () => {
    const spy = vi.spyOn(globalThis, "setTimeout");
    const mod = await import("./server.js");

    // Epoch 1: create pool, capture its timer callback before it fires
    mod.getPool();
    const epoch1Cb = spy.mock.calls[spy.mock.calls.length - 1]?.[0] as () => void;
    expect(epoch1Cb).toBeDefined();
    expect(mod.poolGeneration).toBe(1);

    // Let epoch-1 timer fire naturally → pool closes
    vi.advanceTimersByTime(30_001);
    await vi.runAllTimersAsync();
    expect(mod.pool).toBeNull();

    // Epoch 2: new pool created, generation advances
    mod.getPool();
    expect(mod.poolGeneration).toBe(2);

    // Fire epoch-1 callback as if clearTimeout hadn't worked
    epoch1Cb();

    // Pool must survive: gen(1) !== poolGeneration(2)
    expect(mod.pool).not.toBeNull();
  });
});

describe("shutdown", () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("MYSQL_USER", "testuser");
    vi.stubEnv("MYSQL_PASSWORD", "testpass");
  });

  it("clears idle timer and nulls pool", async () => {
    const mod = await import("./server.js");
    mod.getPool();
    expect(mod.pool).not.toBeNull();

    await mod.shutdown();
    expect(mod.pool).toBeNull();
  });

  it("is idempotent - second call is no-op", async () => {
    const mod = await import("./server.js");
    mod.getPool();
    await mod.shutdown();
    expect(mod.pool).toBeNull();

    await mod.shutdown();
    expect(mod.pool).toBeNull();
  });
});

describe("tool handler", () => {
  let mockQuery: ReturnType<typeof vi.fn>;
  let handleCallTool: (typeof import("./server.js"))["handleCallTool"];

  beforeEach(async () => {
    vi.resetModules();
    mockQuery = vi.fn();
    const mockPool = {
      query: mockQuery,
      end: vi.fn().mockResolvedValue(undefined),
    };
    vi.doMock("mysql2/promise", () => ({
      default: { createPool: () => mockPool },
    }));
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("MYSQL_USER", "testuser");
    vi.stubEnv("MYSQL_PASSWORD", "testpass");
    const mod = await import("./server.js");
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
});

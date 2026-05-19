import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import fs from "fs";
import os from "os";
import path from "path";

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("validateDatabaseName", () => {
  let validateDatabaseName: (typeof import("./server.js"))["validateDatabaseName"];
  beforeAll(async () => { ({ validateDatabaseName } = await import("./server.js")); });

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
  let validateTableName: (typeof import("./server.js"))["validateTableName"];
  beforeAll(async () => { ({ validateTableName } = await import("./server.js")); });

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
  let parseIdleTimeout: (typeof import("./server.js"))["parseIdleTimeout"];
  beforeAll(async () => { ({ parseIdleTimeout } = await import("./server.js")); });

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
  let parseConnectionLimit: (typeof import("./server.js"))["parseConnectionLimit"];
  beforeAll(async () => { ({ parseConnectionLimit } = await import("./server.js")); });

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

describe("buildSslConfig", () => {
  let buildSslConfig: (typeof import("./server.js"))["buildSslConfig"];
  beforeAll(async () => { ({ buildSslConfig } = await import("./server.js")); });

  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns undefined when MYSQL_SSL is not set", () => {
    expect(buildSslConfig()).toBeUndefined();
  });

  it("returns undefined when MYSQL_SSL is not 'true'", () => {
    vi.stubEnv("MYSQL_SSL", "false");
    expect(buildSslConfig()).toBeUndefined();
  });

  it("returns ssl object with rejectUnauthorized true by default", () => {
    vi.stubEnv("MYSQL_SSL", "true");
    const ssl = buildSslConfig() as any;
    expect(ssl).toBeDefined();
    expect(ssl.rejectUnauthorized).toBe(true);
    expect(ssl.ca).toBeUndefined();
  });

  it("emits warning when no CA and rejectUnauthorized is true", () => {
    vi.stubEnv("MYSQL_SSL", "true");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    buildSslConfig();
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("NOT verified"));
  });

  it("reads CA file when MYSQL_SSL_CA is set", () => {
    const tmpCa = path.join(os.tmpdir(), "test-ca.pem");
    fs.writeFileSync(tmpCa, "fake-cert-content");
    try {
      vi.stubEnv("MYSQL_SSL", "true");
      vi.stubEnv("MYSQL_SSL_CA", tmpCa);
      const ssl = buildSslConfig() as any;
      expect(ssl.ca.toString()).toBe("fake-cert-content");
      expect(ssl.rejectUnauthorized).toBe(true);
    } finally {
      fs.unlinkSync(tmpCa);
    }
  });

  it("sets rejectUnauthorized false when MYSQL_SSL_REJECT_UNAUTHORIZED=false", () => {
    vi.stubEnv("MYSQL_SSL", "true");
    vi.stubEnv("MYSQL_SSL_REJECT_UNAUTHORIZED", "false");
    const ssl = buildSslConfig() as any;
    expect(ssl.rejectUnauthorized).toBe(false);
  });

  it("does not warn when MYSQL_SSL_REJECT_UNAUTHORIZED is false", () => {
    vi.stubEnv("MYSQL_SSL", "true");
    vi.stubEnv("MYSQL_SSL_REJECT_UNAUTHORIZED", "false");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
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

  it("scheduleIdleClose caps timer at IDLE_MAX (86_400_000) for huge timeout values", async () => {
    vi.resetModules();
    vi.stubEnv("MYSQL_IDLE_TIMEOUT_MS", "90000000");
    const spy = vi.spyOn(globalThis, "setTimeout");
    const mod = await import("./server.js");
    mod.scheduleIdleClose();
    expect(spy).toHaveBeenCalledWith(expect.any(Function), 86_400_000);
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
    const gen = mod.getPoolStatus().generation;
    mod.getPool();
    expect(mod.getPoolStatus().generation).toBe(gen + 1);
    mod.getPool();
    expect(mod.getPoolStatus().generation).toBe(gen + 1); // reuse — no extra increment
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
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("MYSQL_USER", "testuser");
    vi.stubEnv("MYSQL_PASSWORD", "testpass");
    vi.stubEnv("MYSQL_IDLE_TIMEOUT_MS", "30000");
    const mod = await import("./server.js");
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
    const mod = await import("./server.js");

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
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("MYSQL_USER", "testuser");
    vi.stubEnv("MYSQL_PASSWORD", "testpass");
  });

  it("clears idle timer and nulls pool", async () => {
    const mod = await import("./server.js");
    mod.getPool();
    expect(mod.getPoolStatus().active).toBe(true);

    await mod.shutdown();
    expect(mod.getPoolStatus().active).toBe(false);
  });

  it("second getPool-shutdown cycle drains the new pool", async () => {
    vi.resetModules();
    const end1 = vi.fn().mockResolvedValue(undefined);
    const end2 = vi.fn().mockResolvedValue(undefined);
    let callCount = 0;
    vi.doMock("mysql2/promise", () => ({
      default: {
        createPool: () => {
          callCount++;
          return { end: callCount === 1 ? end1 : end2 };
        },
      },
    }));
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("MYSQL_USER", "testuser");
    vi.stubEnv("MYSQL_PASSWORD", "testpass");
    const mod = await import("./server.js");
    mod.getPool();
    await mod.shutdown(); // closes pool1, resets shuttingDown
    mod.getPool(); // creates pool2
    await mod.shutdown(); // must close pool2
    expect(end1).toHaveBeenCalledTimes(1);
    expect(end2).toHaveBeenCalledTimes(1);
    vi.doUnmock("mysql2/promise");
  });

  it("is idempotent - second call is no-op", async () => {
    const mod = await import("./server.js");
    mod.getPool();
    await mod.shutdown();
    expect(mod.getPoolStatus().active).toBe(false);

    await mod.shutdown();
    expect(mod.getPoolStatus().active).toBe(false);
  });
});

describe("dotenv.config with missing env file", () => {
  it("loads module without error when MYSQL_ENV points to a non-existent file", async () => {
    vi.resetModules();
    vi.stubEnv("MYSQL_ENV", "/tmp/does-not-exist-mcp-server.env");
    vi.stubEnv("NODE_ENV", "test");
    await expect(import("./server.js")).resolves.toBeDefined();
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
      escapeId: vi.fn((s: string) => `\`${s}\``),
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
});

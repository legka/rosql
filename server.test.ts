import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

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

  it("getPool increments generation counter", async () => {
    const mod = await import("./server.js");
    const gen = mod.poolGeneration;
    mod.getPool();
    expect(mod.poolGeneration).toBe(gen + 1);
  });

  it("timer fired after idle closes pool", async () => {
    const mod = await import("./server.js");
    mod.getPool();
    expect(mod.pool).not.toBeNull();

    vi.advanceTimersByTime(30_001);
    await vi.runAllTimersAsync();
    expect(mod.pool).toBeNull();
  });

  it("generation counter prevents stale timer from closing new pool", async () => {
    const mod = await import("./server.js");
    mod.getPool();
    expect(mod.pool).not.toBeNull();

    const spy = vi.spyOn(globalThis, "setTimeout");
    mod.getPool();
    const timerCb = spy.mock.calls[spy.mock.calls.length - 1]?.[0] as () => void;
    expect(timerCb).toBeDefined();

    mod.getPool();

    timerCb();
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

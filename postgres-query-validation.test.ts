import { describe, it, expect } from "vitest";
import {
  scanPostgresSql,
  validatePostgresSelectQuery,
  readPostgresExplain,
  type PostgresExplainSummary,
} from "./src/postgres-query-validation.js";
import type { ValidateSelectQueryResult } from "./src/query-validation.js";

function expectOk(res: ValidateSelectQueryResult): asserts res is { ok: true; normalisedSql: string } {
  expect(res.ok).toBe(true);
}
function expectFail(res: ValidateSelectQueryResult): asserts res is { ok: false; reason: string } {
  expect(res.ok).toBe(false);
}

describe("scanPostgresSql", () => {
  it("strips line and block comments and keeps dollar quotes", () => {
    const scanned = scanPostgresSql("SELECT $tag$ ; -- not a split\n drop $tag$ /* ; */ FROM app.users");
    expect(scanned.ok).toBe(true);
    if (scanned.ok) {
      expect(scanned.multiple).toBe(false);
      expect(scanned.stripped).toContain("$tag$ ; -- not a split\n drop $tag$");
      expect(scanned.stripped).not.toContain("/*");
    }
  });

  it("flags a second statement outside quotes", () => {
    const scanned = scanPostgresSql("SELECT 1 FROM app.users; SELECT 2 FROM app.orders");
    expect(scanned.ok).toBe(true);
    if (scanned.ok) expect(scanned.multiple).toBe(true);
  });
});

describe("validatePostgresSelectQuery", () => {
  const maxLength = 16384;
  const maxRows = 1000;

  it("accepts schema.table and adds a limit", () => {
    const res = validatePostgresSelectQuery("SELECT id FROM app.users WHERE id = 1", maxLength, maxRows);
    expectOk(res);
    expect(res.normalisedSql).toContain('FROM "app"."users"');
    expect(res.normalisedSql).toContain("LIMIT 1000");
  });

  it("puts the union limit after the whole statement", () => {
    const res = validatePostgresSelectQuery(
      "SELECT id FROM app.users UNION SELECT id FROM app.orders",
      maxLength,
      maxRows
    );
    expectOk(res);
    expect(res.normalisedSql.endsWith("LIMIT 1000")).toBe(true);
    expect(res.normalisedSql.indexOf("LIMIT 1000")).toBeGreaterThan(res.normalisedSql.indexOf("UNION"));
  });

  it("accepts a semicolon that lives inside a dollar quote", () => {
    const res = validatePostgresSelectQuery("SELECT $tag$ ; drop $tag$ AS note FROM app.users", maxLength, maxRows);
    expectOk(res);
  });

  it("rejects a second statement, an unqualified table, SELECT INTO, and pg_sleep", () => {
    expectFail(validatePostgresSelectQuery("SELECT 1 FROM app.users; SELECT 2 FROM app.orders", maxLength, maxRows));
    const unqualified = validatePostgresSelectQuery("SELECT * FROM users", maxLength, maxRows);
    expectFail(unqualified);
    expect(unqualified.reason).toContain("schema.table");
    const into = validatePostgresSelectQuery("SELECT * INTO copy FROM app.users", maxLength, maxRows);
    expectFail(into);
    expect(into.reason).toContain("SELECT INTO");
    const sleepy = validatePostgresSelectQuery("SELECT pg_sleep(1) FROM app.users", maxLength, maxRows);
    expectFail(sleepy);
    expect(sleepy.reason).toContain("PG_SLEEP");
    const dblink = validatePostgresSelectQuery("SELECT dblink_connect('host=localhost') FROM app.users", maxLength, maxRows);
    expectFail(dblink);
  });

  it("rejects functions that run SQL given as text", () => {
    for (const sql of [
      "SELECT query_to_xml('select dblink_exec(''dbname=app'', ''delete from app.users'')', true, true, '') FROM app.t",
      "SELECT query_to_xml_and_xmlschema('select 1', true, true, '') FROM app.t",
      "SELECT cursor_to_xml('c', 10, true, true, '') FROM app.t",
      "SELECT * FROM ts_stat('select pg_advisory_lock(1)')",
      "SELECT database_to_xml(true, true, '') FROM app.t",
    ]) {
      expectFail(validatePostgresSelectQuery(sql, maxLength, maxRows));
    }
  });

  it("rejects every session-level and try advisory lock", () => {
    for (const fn of [
      "pg_try_advisory_lock_shared",
      "pg_try_advisory_xact_lock",
      "pg_try_advisory_xact_lock_shared",
    ]) {
      const res = validatePostgresSelectQuery(`SELECT ${fn}(42) FROM app.t LIMIT 1`, maxLength, maxRows);
      expectFail(res);
      expect(res.reason).toContain(fn.toUpperCase());
    }
  });

  it("rejects a limit above the cap", () => {
    const res = validatePostgresSelectQuery("SELECT id FROM app.users LIMIT 1001", maxLength, maxRows);
    expectFail(res);
    expect(res.reason).toContain("exceeds maximum allowed rows");
  });
});

describe("readPostgresExplain", () => {
  it("uses the maximum Plan Rows and notices a sequential scan", () => {
    const summary: PostgresExplainSummary = readPostgresExplain([{
      "QUERY PLAN": [{
        Plan: {
          "Node Type": "Nested Loop",
          "Plan Rows": 10,
          Plans: [
            { "Node Type": "Seq Scan", "Plan Rows": 5000, Plans: [] },
            { "Node Type": "Index Scan", "Plan Rows": 1, Plans: [] },
          ],
        },
      }],
    }]);
    expect(summary.estimatedRows).toBe(5000);
    expect(summary.hasFullScan).toBe(true);
  });
});

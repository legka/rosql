import { describe, it, expect } from "vitest";
import { validateSelectQuery, stripSqlComments, type ValidateSelectQueryResult } from "./src/query-validation.js";

/** Narrows a successful result — fails the test if ok is false. */
function expectOk(res: ValidateSelectQueryResult): asserts res is { ok: true; normalisedSql: string } {
  expect(res.ok).toBe(true);
}
/** Narrows a failed result — fails the test if ok is true. */
function expectFail(res: ValidateSelectQueryResult): asserts res is { ok: false; reason: string } {
  expect(res.ok).toBe(false);
}

describe("stripSqlComments", () => {
  it("strips basic line comments", () => {
    const sql = "SELECT * FROM db.users -- this is a comment";
    expect(stripSqlComments(sql).trim()).toBe("SELECT * FROM db.users");
  });

  it("strips hash line comments", () => {
    const sql = "SELECT * FROM db.users # this is a comment";
    expect(stripSqlComments(sql).trim()).toBe("SELECT * FROM db.users");
  });

  it("strips block comments", () => {
    const sql = "SELECT * /* middle comment */ FROM db.users";
    expect(stripSqlComments(sql).trim()).toBe("SELECT *  FROM db.users");
  });

  it("does not strip comment characters inside strings or backticks", () => {
    const sql = "SELECT '-- not a comment', \"# not either\", `/* not this */` FROM db.users";
    expect(stripSqlComments(sql).trim()).toBe("SELECT '-- not a comment', \"# not either\", `/* not this */` FROM db.users");
  });
});

describe("validateSelectQuery", () => {
  const maxLength = 16384;
  const maxRows = 1000;

  it("accepts valid fully qualified SELECT queries", () => {
    const res = validateSelectQuery("SELECT id, name FROM app.users WHERE id = 1", maxLength, maxRows);
    expectOk(res);
    expect(res.normalisedSql).toContain("LIMIT 1000");
  });

  it("accepts query with user specified limit below maxRows", () => {
    const res = validateSelectQuery("SELECT * FROM app.users LIMIT 10", maxLength, maxRows);
    expectOk(res);
    expect(res.normalisedSql).toContain("LIMIT 10");
  });

  it("rejects query with user specified limit exceeding maxRows", () => {
    const res = validateSelectQuery("SELECT * FROM app.users LIMIT 1001", maxLength, maxRows);
    expectFail(res);
    expect(res.reason).toContain("exceeds maximum allowed rows");
  });

  it("rejects unqualified table names", () => {
    const res = validateSelectQuery("SELECT * FROM users", maxLength, maxRows);
    expectFail(res);
    expect(res.reason).toContain("All table references must be fully qualified");
  });

  it("rejects disallowed statement types", () => {
    const queries = [
      "INSERT INTO app.users (id) VALUES (1)",
      "UPDATE app.users SET name = 'foo' WHERE id = 1",
      "DELETE FROM app.users WHERE id = 1",
      "TRUNCATE TABLE app.users",
      "DROP TABLE app.users",
      "CREATE TABLE app.users (id INT)",
      "ALTER TABLE app.users ADD COLUMN id INT",
      "SHOW TABLES"
    ];
    for (const sql of queries) {
      const res = validateSelectQuery(sql, maxLength, maxRows);
      expectFail(res);
      expect(res.reason).toBe("Only SELECT statements are allowed");
    }
  });

  it("rejects multiple statements", () => {
    const res = validateSelectQuery("SELECT * FROM app.users; SELECT * FROM app.logs", maxLength, maxRows);
    expectFail(res);
    expect(res.reason).toContain("Multiple statements are not allowed");
  });

  it("rejects INTO clauses", () => {
    const res = validateSelectQuery("SELECT * FROM app.users INTO OUTFILE '/tmp/out'", maxLength, maxRows);
    expectFail(res);
    expect(res.reason).toContain("INTO clauses are not allowed");
  });

  it("rejects locking reads", () => {
    const res1 = validateSelectQuery("SELECT * FROM app.users FOR UPDATE", maxLength, maxRows);
    expectFail(res1);
    expect(res1.reason).toContain("Locking reads (FOR UPDATE, LOCK IN SHARE MODE) are not allowed");

    const res2 = validateSelectQuery("SELECT * FROM app.users LOCK IN SHARE MODE", maxLength, maxRows);
    expectFail(res2);
    expect(res2.reason).toContain("Locking reads (FOR UPDATE, LOCK IN SHARE MODE) are not allowed");
  });

  it("rejects legacy PROCEDURE ANALYSE", () => {
    const res = validateSelectQuery("SELECT * FROM app.users PROCEDURE ANALYSE()", maxLength, maxRows);
    expectFail(res);
    expect(res.reason).toContain("PROCEDURE ANALYSE is not supported");
  });

  it("accepts valid UNION ALL queries", () => {
    const res = validateSelectQuery("SELECT a FROM app.t1 UNION ALL SELECT b FROM app.t2", maxLength, maxRows);
    expectOk(res);
    expect(res.normalisedSql).toContain("UNION ALL");
  });

  it("rejects UNION ALL queries with unqualified tables", () => {
    const res = validateSelectQuery("SELECT a FROM app.t1 UNION ALL SELECT b FROM t2", maxLength, maxRows);
    expectFail(res);
    expect(res.reason).toContain("All table references must be fully qualified");
  });

  it("accepts CTE queries with physical tables fully qualified", () => {
    const res = validateSelectQuery("WITH recent AS (SELECT id FROM app.orders) SELECT * FROM recent", maxLength, maxRows);
    expectOk(res);
  });

  it("rejects CTE queries where physical tables inside CTE are unqualified", () => {
    const res = validateSelectQuery("WITH recent AS (SELECT id FROM orders) SELECT * FROM recent", maxLength, maxRows);
    expectFail(res);
    expect(res.reason).toContain("All table references must be fully qualified");
  });

  it("rejects when input exceeds max length", () => {
    const res = validateSelectQuery("SELECT * FROM app.users", 10, maxRows);
    expectFail(res);
    expect(res.reason).toContain("exceeds maximum length");
  });

  it("rejects control characters", () => {
    const res = validateSelectQuery("SELECT * FROM app.users\0", maxLength, maxRows);
    expectFail(res);
    expect(res.reason).toContain("invalid control characters");
  });

  it("rejects \\x1a control character", () => {
    const res = validateSelectQuery("SELECT * FROM app.users\x1a", maxLength, maxRows);
    expectFail(res);
    expect(res.reason).toContain("invalid control characters");
  });

  it("rejects empty string", () => {
    const res = validateSelectQuery("", maxLength, maxRows);
    expectFail(res);
  });

  it("rejects whitespace-only input", () => {
    const res = validateSelectQuery("   \n\t  ", maxLength, maxRows);
    expectFail(res);
    expect(res.reason).toContain("cannot be empty");
  });

  it("rejects SELECT INTO DUMPFILE", () => {
    const res = validateSelectQuery("SELECT * FROM app.users INTO DUMPFILE '/tmp/dump'", maxLength, maxRows);
    expectFail(res);
    expect(res.reason).toContain("INTO clauses are not allowed");
  });

  it("rejects SELECT INTO @variable", () => {
    const res = validateSelectQuery("SELECT id INTO @myvar FROM app.users", maxLength, maxRows);
    expectFail(res);
    expect(res.reason).toContain("INTO clauses are not allowed");
  });

  it("rejects user-submitted EXPLAIN", () => {
    const res = validateSelectQuery("EXPLAIN SELECT * FROM app.users", maxLength, maxRows);
    expectFail(res);
    expect(res.reason).toBe("Only SELECT statements are allowed");
  });

  it("rejects user-submitted DESCRIBE", () => {
    const res = validateSelectQuery("DESCRIBE app.users", maxLength, maxRows);
    expectFail(res);
    // May be caught at parse level ("Invalid or unsupported SQL") or type level
  });

  it("rejects subquery with unqualified table", () => {
    const res = validateSelectQuery("SELECT * FROM app.orders WHERE user_id IN (SELECT id FROM users)", maxLength, maxRows);
    expectFail(res);
    expect(res.reason).toContain("All table references must be fully qualified");
  });

  it("accepts subquery with qualified table", () => {
    const res = validateSelectQuery("SELECT * FROM app.orders WHERE user_id IN (SELECT id FROM app.users)", maxLength, maxRows);
    expectOk(res);
  });

  it("rejects JOIN with unqualified table", () => {
    const res = validateSelectQuery("SELECT * FROM app.orders JOIN users ON app.orders.user_id = users.id", maxLength, maxRows);
    expectFail(res);
    expect(res.reason).toContain("All table references must be fully qualified");
  });

  it("accepts JOIN with qualified tables", () => {
    const res = validateSelectQuery("SELECT * FROM app.orders JOIN app.users ON app.orders.user_id = app.users.id", maxLength, maxRows);
    expectOk(res);
  });

  it("accepts trailing semicolon", () => {
    const res = validateSelectQuery("SELECT * FROM app.users;", maxLength, maxRows);
    expectOk(res);
  });

  it("allows semicolons inside string literals", () => {
    const res = validateSelectQuery("SELECT 'a;b' AS value FROM app.users", maxLength, maxRows);
    expectOk(res);
  });

  it("allows information_schema when fully qualified", () => {
    const res = validateSelectQuery("SELECT * FROM information_schema.tables", maxLength, maxRows);
    expectOk(res);
  });

  it("rejects comment-smuggled keywords", () => {
    // After stripping comments, this is just "SELECT * FROM app.users   DELETE FROM app.logs"
    // which should fail parsing
    const res = validateSelectQuery("SELECT * FROM app.users /* */ DELETE FROM app.logs", maxLength, maxRows);
    expectFail(res);
  });

  it("allows single statement with trailing semicolon followed by comment", () => {
    // After stripping "-- DROP TABLE app.users", the remaining SQL is
    // "SELECT * FROM app.users;" which is a valid single statement with trailing semicolon
    const res = validateSelectQuery("SELECT * FROM app.users; -- DROP TABLE app.users", maxLength, maxRows);
    expectOk(res);
  });

  it("rejects non-literal LIMIT or OFFSET", () => {
    const res1 = validateSelectQuery("SELECT * FROM app.users LIMIT ?", maxLength, maxRows);
    expectFail(res1);
    expect(res1.reason).toContain("LIMIT must be a literal number");

    const res2 = validateSelectQuery("SELECT * FROM app.users LIMIT 10 + 10", maxLength, maxRows);
    expectFail(res2);
    // Captured by parser or by the literal type check
  });

  it("enforces limits across UNION branches and overall union limit", () => {
    // Branch exceeds maxRows
    const res1 = validateSelectQuery("(SELECT a FROM app.t1 LIMIT 1001) UNION ALL (SELECT b FROM app.t2 LIMIT 10)", maxLength, maxRows);
    expectFail(res1);
    expect(res1.reason).toContain("exceeds maximum allowed rows");

    // Overall union limit exceeds maxRows
    const res2 = validateSelectQuery("(SELECT a FROM app.t1 LIMIT 10) UNION ALL (SELECT b FROM app.t2 LIMIT 20) LIMIT 1001", maxLength, maxRows);
    expectFail(res2);
    expect(res2.reason).toContain("exceeds maximum allowed rows");

    // Valid branch and overall union limits
    const res3 = validateSelectQuery("(SELECT a FROM app.t1 LIMIT 10) UNION ALL (SELECT b FROM app.t2 LIMIT 20) LIMIT 30", maxLength, maxRows);
    expectOk(res3);
  });

  it("rejects user-variable assignments", () => {
    const res1 = validateSelectQuery("SELECT @x := 1 FROM app.users", maxLength, maxRows);
    expectFail(res1);
    expect(res1.reason).toContain("User-variable assignments are not allowed");

    const res2 = validateSelectQuery("SELECT id, @foo := email FROM app.users", maxLength, maxRows);
    expectFail(res2);
    expect(res2.reason).toContain("User-variable assignments are not allowed");
  });

  it("rejects dangerous side-effect / DoS functions", () => {
    const dangerous = [
      "SELECT SLEEP(1) FROM app.users",
      "SELECT BENCHMARK(1000000, MD5('test')) FROM app.users",
      "SELECT GET_LOCK('lock', 5) FROM app.users",
      "SELECT LOAD_FILE('/etc/passwd') FROM app.users",
      "SELECT RELEASE_LOCK('lock') FROM app.users"
    ];
    for (const sql of dangerous) {
      const res = validateSelectQuery(sql, maxLength, maxRows);
      expectFail(res);
      expect(res.reason).toMatch(/Function [A-Z_]+ is not allowed/);
    }
  });

  it("enforces maxOffset and rejects high offset", () => {
    const res1 = validateSelectQuery("SELECT * FROM app.users LIMIT 10 OFFSET 100001", maxLength, maxRows, 100000);
    expectFail(res1);
    expect(res1.reason).toContain("exceeds maximum allowed offset");

    const res2 = validateSelectQuery("SELECT * FROM app.users LIMIT 10 OFFSET 500", maxLength, maxRows, 1000);
    expectOk(res2);
  });
});

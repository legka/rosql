# Backlog

Issues triaged from crew review + security review. Priorities:
- **P0** — blocker; do not ship without fixing
- **P1** — high; security or correctness risk in production
- **P2** — medium; design, coverage, or doc debt
- **P3** — low; nits and style

---

## P0 — Blockers

- [x] **No upper bound on `MYSQL_CONNECTION_LIMIT`** `server.ts:84-88`
  `parseConnectionLimit` applies no ceiling. A value of `99999` silently exhausts MySQL server-side connection slots and file descriptors. Apply a documented cap (e.g. 100) mirroring the `IDLE_MAX` pattern.

- [x] **`CallToolRequestSchema` handler has zero test coverage** `server.ts:137-177`
  All three tool branches (`show_databases`, `show_tables`, `show_create_table`), the `default` / unknown-tool branch, and the outer `catch` block that produces `isError: true` responses are completely untested. Mock `getPool`/`db.query` with `vi.fn()` and add a `describe("tool handler")` suite covering every branch.

---

## P1 — High (security & runtime correctness)

- [ ] **`ssl: {}` does no certificate verification** `server.ts:51`
  `MYSQL_SSL=true` encrypts the wire but accepts any certificate — trivially MITMable. Add `MYSQL_SSL_CA` and `MYSQL_SSL_REJECT_UNAUTHORIZED` env vars, document that the current `{}` form skips server verification, and update the README env-var table.

- [ ] **SQL identifiers should use `mysql.escapeId()` not manual backticks** `server.ts:151,161`
  `SHOW TABLES FROM \`${database}\`` and the `split('.').map(p => \`\`${p}\`\`).join('.')` for `show_create_table` use manual backtick wrapping. Defense-in-depth: replace with `db.escapeId(database)` / `db.escapeId(table)` (mysql2 supports this). Current validation is the first line of defense and should stay; escapeId is the second.

- [ ] **`getPool` is not concurrency-safe** `server.ts:43-57`
  Two concurrent async callers both observe `pool === null`, both call `mysql.createPool`, both increment `poolGeneration`, and the first pool is orphaned with no `end()` call. Pool creation in mysql2 is synchronous — a synchronous check-and-assign is sufficient but the current double-bump of `poolGeneration` also breaks the timer guard. Serialize pool creation.

- [ ] **`arguments?.database as string` coerces `undefined` to `"undefined"`** `server.ts:148`
  When an MCP client sends no `arguments` object, the optional-chain yields `undefined`, which `as string` coerces to the literal string `"undefined"` — then sent to MySQL as a real database name. Check `typeof === "string"` before casting; treat absent/non-string as a missing required parameter.

- [ ] **`table as string` causes opaque `TypeError` for non-string input** `server.ts:156`
  A non-string value reaching `table.split('.')` throws `TypeError: table.split is not a function`, which the outer `catch` returns as "An internal database error occurred" with no useful hint to the caller. Same fix: type-check before cast.

- [ ] **`console.error("Database error:", error)` leaks full mysql2 error object** `server.ts:169`
  mysql2 attaches `error.sql`, `error.sqlMessage`, and potentially credential fragments to error objects. These reach the host log (e.g. Claude Desktop) via stderr. Log only `error.message`; do not serialise the full object.

- [ ] **Credentials require read-only MySQL account — document as deployment requirement**
  The pool carries whatever privileges the supplied credentials hold. The tool surface is schema-read-only, but nothing enforces that at the DB level. Add a README section recommending `GRANT SELECT, SHOW VIEW ON *.* TO 'mcp_user'@'%'` as a required deployment step.

- [ ] **`show_tables` and `show_create_table` handler paths untested** `server.ts:147-162`
  The wiring from handler argument → validator → error throw → correct `McpError` code is not exercised. Add tests: invalid database name → `ErrorCode.InvalidParams`; valid name → correct `SHOW TABLES FROM \`db\`` query; `database.table` format → `SHOW CREATE TABLE \`db\`.\`tbl\`` query.

- [ ] **`default` (unknown tool) and outer `catch` (isError) branches untested** `server.ts:163-175`
  The `MethodNotFound` throw and the `isError: true` response shape are distinct protocol behaviours. Add tests: unknown tool name → `McpError` with `MethodNotFound`; `db.query` throws plain `Error` → `result.isError === true`.

- [ ] **`IDLE_MAX` cap and pool reuse not tested** `server.ts:19-22, 43-57`
  - A value of `MYSQL_IDLE_TIMEOUT_MS=90000000` should produce a timer capped at `86_400_000`; assert `setTimeout` receives that value.
  - Calling `getPool()` twice should return the same pool and call `mysql.createPool` exactly once; this core correctness property has no test.

---

## P2 — Medium (design, documentation, coverage gaps)

- [ ] **Config loading runs at module parse time** `server.ts:14-17`
  `dotenv.config`, all `process.env` reads, `parseIdleTimeout`, and `parseConnectionLimit` fire as top-level side effects with no injection seam. Move into `main()` and pass config explicitly to `getPool`/`scheduleIdleClose`. This also eliminates the test-only workaround of calling `vi.resetModules()` to force re-evaluation.

- [ ] **Exported mutable singletons exist only for test visibility** `server.ts:24-26`
  `pool`, `idleTimer`, and `poolGeneration` are exported so tests can assert on `mod.pool` etc., making the test suite a hidden second owner of pool lifecycle state. Unexport them; expose a narrow `getPoolStatus(): { active: boolean; generation: number }` for test observability, or restructure tests to use only the `getPool`/`shutdown` public contract.

- [ ] **Idle-close callback swallows `end()` errors with no log** `server.ts:35-38`
  `old.end().catch(() => {})` drops all errors — timeouts, broken sockets — silently. At minimum log the error (`console.error("pool.end() failed:", e.message)`) before swallowing.

- [ ] **Post-shutdown `getPool` leaves new pool undrained on second `shutdown`** `server.ts:183-196`
  `shuttingDown` is never reset, so `getPool → shutdown → getPool → shutdown` leaves the second pool alive. Either document `shutdown` as terminal and guard `getPool` against it, or reset `shuttingDown` on a clean close.

- [ ] **Shutdown race: new idle timer armed after `shutdown` clears the old one** `server.ts:26-39`
  A request that calls `getPool` concurrently with `shutdown` arms a fresh timer via `scheduleIdleClose`; that timer fires after shutdown completes and calls `old.end()` on an already-closed pool. Check the `shuttingDown` flag inside the timer callback before calling `old.end()`.

- [ ] **`MYSQL_SSL` missing from README env-var table** (`README.md`)
  The variable is consumed at line 44 and controls TLS, but does not appear in the documented env-var table. Users have no documented path to enable SSL.

- [ ] **`MYSQL_PORT` not configurable** `server.ts:46-56` / `README.md`
  The pool is created without a `port` field (defaults to 3306). Add `port: Number(process.env.MYSQL_PORT) || 3306` to the pool config and document it in the README table; or add an explicit README note that port 3306 is assumed.

- [ ] **Redundant dynamic imports in validate test suites** `server.test.ts:14+`
  `await import("./server.js")` is called in every `it` across `validateDatabaseName` and `validateTableName` (11+ calls) with no `vi.resetModules()` between them — each returns the same cached module. Hoist one import per `describe` block.

- [ ] **Single file owns too many concerns** `server.ts`
  MCP protocol wiring, connection pool lifecycle, input validation, configuration parsing, and the process entry point all live in one file. Extract connection pool management to `pool.ts` and validation + regex constants to `validation.ts`; `server.ts` becomes the wiring and entry-point layer only.

- [ ] **`catch (error: any)` should be `catch (error: unknown)`** `server.ts:169`
  `any` suppresses type safety on the caught value. Change to `unknown` and narrow with `instanceof Error` before accessing `.message`.

- [ ] **Quoting logic for `database.table` should be a named helper** `server.ts:160`
  The inline `split('.').map(p => \`\`${p}\`\`).join('.')` is easy to misread and duplicated in spirit with the plain-name case. Extract to `quoteIdentifier(name: string): string`.

- [ ] **`getPool`, `scheduleIdleClose`, `parseConnectionLimit` missing JSDoc** `server.ts:28,43,84`
  All three have non-obvious contracts: `getPool` increments `poolGeneration` and arms an idle timer; `scheduleIdleClose` uses a generation guard to prevent stale timers from closing newer pools; `parseConnectionLimit` has no stated upper bound. Add one-line JSDoc comments naming these invariants.

- [ ] **`IDLE_MAX` not clamped in `parseIdleTimeout`; cap applied separately in timer** `server.ts:19-22,33`
  `parseIdleTimeout` floors at 10 000 ms but not at `IDLE_MAX`; the cap is applied later via `Math.min` inside `scheduleIdleClose`. The `console.error` warning fires but `idleTimeoutMs` itself is never truncated. Clamp in `parseIdleTimeout` (or immediately after assignment) and remove the separate warning.

---

## P3 — Low (nits & style)

- [ ] **`IDLE_MAX` magic literal needs an inline comment** `server.ts:19`
  `const IDLE_MAX = 86_400_000` — add `// 24 h in ms` on the same line.

- [ ] **Import order: Node built-ins should precede third-party** `server.ts:1-12`
  `os` and `path` are Node built-ins and should appear in their own group above `@modelcontextprotocol/sdk`, `mysql2`, and `dotenv`.

- [ ] **`envFile` assignment has inconsistent continuation indentation** `server.ts:14-15`
  The `||` continuation line has two extra spaces relative to surrounding style. Align or collapse to a one-liner.

- [ ] **`IDLE_MAX` console warning fires in test runs** `server.ts:19-22`
  The cap check and `console.error` are not guarded by `NODE_ENV !== "test"`. Every `vi.resetModules()` call re-executes it and can pollute test output. Gate with the same guard used for `main()`.

- [ ] **`sslEnabled` is a single-use const** `server.ts:41`
  Used only once at line 51. Inline as `ssl: process.env.MYSQL_SSL === "true" ? {} : undefined` and remove the variable.

- [ ] **`dotenv.config` at module parse time runs in every test** `server.ts:16`
  Attempts to read `~/.mysql-schema-mcp-server/.env` on every `vi.resetModules()`. No test asserts graceful handling of a missing env file. Add a test stubbing `MYSQL_ENV` to a non-existent path.

- [ ] **`NAME_RE`, `TABLE_RE`, `NAME_MAX`, `TABLE_MAX` exported but unused externally** `server.ts:59-62`
  No external caller (including the test suite) imports these. Remove the `export` keyword from all four.

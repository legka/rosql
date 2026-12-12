# Design

## Context

See proposal.md for why. `ConnectionProfile.dialect` is the constant `"mysql"`. `getPool()` returns a mysql2 pool. Tool handlers send `SHOW` statements and `validateSelectQuery` imports `node-sql-parser/build/mysql.js`. Query caps already live in `MYSQL_QUERY_*` and stay process-wide.

## Goals / Non-Goals

**Goals:**

- Select the driver from the profile dialect, leaving the no-argument MySQL pool behavior intact for existing tests.
- Give Postgres its own parser file. Do not send Postgres SQL through the MySQL grammar.
- Keep one response envelope for `run_select_query`.

**Non-Goals:**

- No rename of `MYSQL_*` variables. The configuration refactor is a later step.
- No `EXPLAIN ANALYZE`.
- No write tools, no parameters bound by the client, no second binary.

## Decisions

### Dialect and defaults

`parseDialect` accepts empty/`mysql` and `postgres`/`postgresql` (stored as `postgres`). Anything else throws `ConnectionConfigError`, which the tool handler already turns into an invalid parameter. Postgres defaults port to 5432 and database to `postgres`. `MYSQL_DATABASE` and `MYSQL_<NAME>_DATABASE` override the database. MySQL pools still do not send a default database.

### One handle for both drivers

`getPool` returns a small handle: `dialect`, `query` → `[rows, fields]`, `escapeId`, `getConnection`, `end`. The mysql2 pool is wrapped so today's call shape (`query`, `escapeId`, `{ sql, timeout }`) passes through. The `pg` pool is wrapped the same way. `escapeId` on Postgres double-quotes each dotted part. Idle close and shutdown call `end()` on that handle, so the lifecycle tests keep seeing one object per profile.

`pg` is plain JavaScript. The build stays `esbuild --bundle` with nothing marked external.

### Catalog tools

Postgres `show_databases` selects `nspname` from `pg_namespace`, skipping names that start with `pg_toast` or `pg_temp`. `show_tables` filters `pg_class` by the validated schema. `show_create_table` requires `schema.table` and asks Postgres for a `CREATE TABLE` built with `quote_ident`, `format_type`, and `pg_get_constraintdef`. Identifier checks stay the existing `^[A-Za-z0-9_]+$` rules, which also make the literals safe to embed.

### SELECT gate

`src/postgres-query-validation.ts` imports `node-sql-parser/build/postgresql.js`. The comment scanner understands `'...'`, `"..."`, `$tag$...$tag$`, `--`, and `/* */`. It does not treat `#` or backticks as quoting. An interior semicolon outside those spans is a second statement. The parser's own statement list is a second check.

`into.position` set means `SELECT INTO` and is rejected. A normal select has `into.position === null`. Dangerous functions are matched on the last name segment, so `pg_catalog.pg_sleep` is caught. Table refs come from `tableList` (`select::schema::table`); a null schema is rejected unless the name is a CTE.

A missing `LIMIT` is inserted. On a `UNION` the limit is the statement's `_limit`, because setting `limit` on the first arm only limits that arm. `sqlify` then emits double-quoted identifiers.

### Preflight and timeout

The session is `BEGIN READ ONLY` plus `SET LOCAL statement_timeout`. The preflight is `EXPLAIN (FORMAT JSON)` of the normalised statement. The walker reads `Plan Rows` (the maximum in the tree) and treats `Seq Scan` as a full scan. `MYSQL_QUERY_EXPLAIN_MODE` still means reject or warn. Row and byte truncation use the same envelope as MySQL.

`FOR UPDATE` / `FOR SHARE` do not parse in this grammar, so they fail as invalid SQL before execution.

## Risks / Trade-offs

- [Reconstructed `CREATE TABLE` omits indexes, partitions, and some defaults] → Columns, nullability, and table constraints are included. It is a catalog reading, not `pg_dump`.
- [`Plan Rows` is an estimate and a parent repeats child rows] → The cap uses the maximum node, not a sum, and stays a heuristic next to a read-only role.
- [node-pg will run multiple statements in one simple query] → The scanner and the parser both reject a second statement before the text is sent.
- [Wrapping the mysql2 pool could drift from the object tests used to see] → The wrapper delegates `query`, `escapeId`, `getConnection`, and `end` unchanged, and the same wrapper is reused for the life of the slot.

## Migration Plan

Set `MYSQL_DIALECT=postgres` or `MYSQL_<NAME>_DIALECT=postgres` on a profile. MySQL profiles need no change. Rollback is unsetting the dialect variable.

## Open Questions

None.

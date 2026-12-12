# Proposal

## Why

Named profiles can already point at more than one server, but every profile is MySQL. A Postgres database needs a different driver, different catalog queries, and a different read-only SELECT gate. The profile record already has a dialect field, so this change makes that field real.

## What Changes

- Read `MYSQL_DIALECT` and `MYSQL_<NAME>_DIALECT`. Unset means `mysql`. `postgres` and `postgresql` select Postgres. Any other value is a configuration error.
- Open a `pg` pool for a Postgres profile. Default port is 5432. `MYSQL_DATABASE` / `MYSQL_<NAME>_DATABASE` selects the database, defaulting to `postgres`.
- On a Postgres profile, `show_databases` lists schemas, `show_tables` lists relations in the schema passed as `database`, and `show_create_table` requires `schema.table` and returns a reconstructed `CREATE TABLE`.
- `run_select_query` on Postgres parses with the Postgres dialect, requires `schema.table`, rejects writes and dangerous functions, runs inside `BEGIN READ ONLY`, caps the plan with `EXPLAIN (FORMAT JSON)` (never `ANALYZE`), and sets `statement_timeout`.
- MySQL profiles keep today's statements, parser, and `EXPLAIN` rows.

## Capabilities

### New Capabilities

- `postgres`: Postgres as a profile dialect, including catalog tools and the read-only SELECT gate.

### Modified Capabilities

- None. MySQL connection behavior is unchanged. The prefixed env layout stays until the configuration refactor.

## Impact

- `src/config.ts`, `src/pool.ts`, `src/tools.ts`, a new Postgres SQL validator, README, tests.
- New runtime dependency: `pg` (plain JavaScript; no native addon).
- Query caps stay on the existing `MYSQL_QUERY_*` variables for both dialects.

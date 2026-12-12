# Tasks

## 1. Dialect on the profile

- [x] 1.1 Parse `MYSQL_DIALECT` / `MYSQL_<NAME>_DIALECT`, default Postgres port 5432 and database `postgres`, and verify tests cover `mysql`, `postgres`, `postgresql`, a bad value, and the port and database overrides

## 2. Pools

- [x] 2.1 Wrap mysql2 and `pg` behind one handle in `src/pool.ts`, open a `pg` pool only for a Postgres profile, and verify a Postgres profile does not call `mysql.createPool` while existing MySQL pool tests still pass

## 3. Postgres SELECT gate

- [x] 3.1 Add `src/postgres-query-validation.ts` (dollar quotes, single statement, `schema.table`, `SELECT INTO`, dangerous functions, `LIMIT` including `UNION`) and verify `postgres-query-validation.test.ts` covers those cases

## 4. Tools

- [x] 4.1 Dispatch catalog SQL and `run_select_query` (`BEGIN READ ONLY`, `statement_timeout`, `EXPLAIN (FORMAT JSON)`, shared envelope) on the Postgres handle, and verify tool tests cover schemas, `schema.table`, a bare table name, and that a MySQL profile still runs `SHOW DATABASES`

## 5. Docs

- [x] 5.1 Document `MYSQL_DIALECT` and `MYSQL_DATABASE` in the README and verify the section shows a Postgres profile

## Workflow follow-up

- Sync the postgres delta into `openspec/specs/postgres/spec.md` and archive `postgres`.
- Check off roadmap step 3.

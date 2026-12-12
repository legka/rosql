# Proposal

## Why

The suite mocks `mysql2` and `pg`. A change can pass every unit test and still fail against a real server: EXPLAIN plans, read-only transactions, identifier quoting, and the catalog queries are only real once a database answers them. Docker can start both servers for that check without a machine that already has them installed.

## What Changes

- Add `npm run test:integration`. It is not part of `npm test`.
- The command starts MySQL 8.4 and Postgres 16, loads a small `app.users` table, and grants a read-only user.
- Drive `show_databases`, `show_tables`, `show_create_table`, and `run_select_query` against both servers, and run one query through the CLI process.
- Remove the containers when the run finishes.

## Capabilities

### New Capabilities

- `integration-tests`: how the live MySQL and Postgres checks are started and what they must observe.

### Modified Capabilities

- None. The mocked unit suite stays the default `npm test`.

## Impact

- A new integration test, an npm script, and a short README note.
- Requires Docker. No new npm dependency.

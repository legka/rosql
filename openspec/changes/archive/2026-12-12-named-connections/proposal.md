# Proposal

## Why

The server opens one MySQL pool from the unprefixed `MYSQL_*` variables, so one process can inspect only one server. Agents that need a second host today have to run a second copy of the binary with a different env. Named profiles let one process hold db1, db2, and so on, and they give the later Postgres work a connection record to hang a dialect on.

## What Changes

- Load a default profile from the existing unprefixed `MYSQL_*` variables, plus any extra profiles named in `MYSQL_CONNECTIONS`.
- Give every profile its own pool, idle timer, and generation counter. Shutting down closes all of them.
- Add an optional `connection` argument to every tool. Omitting it uses the default profile, so current clients keep working.
- Reject an unknown connection name as an invalid parameter, with the known names in the message.
- Each profile record carries `dialect`, set to `mysql` for every profile in this change. No dialect env var yet.

## Capabilities

### New Capabilities

- `connections`: named connection profiles, per-profile pools, and the optional `connection` argument on tools.

### Modified Capabilities

- None. The single-file build is unchanged.

## Impact

- `src/config.ts`, `src/pool.ts`, `src/tools.ts`, the README env section, and `server.test.ts`.
- Tool input schemas gain an optional `connection` string. Calls that leave it off behave as they do today.
- No new runtime dependencies.

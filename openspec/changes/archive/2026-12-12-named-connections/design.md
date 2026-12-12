# Design

## Context

See proposal.md for why. Today `getPool()` is one mysql2 pool built from unprefixed `MYSQL_*` variables. `buildSslConfig()`, `scheduleIdleClose()`, and `getPoolStatus()` all assume that single pool. Tool handlers call `getPool()` with no arguments. Query limits in `getQueryConfig()` are process-wide and stay that way.

## Goals / Non-Goals

**Goals:**

- Keep every existing no-argument `getPool()`, `scheduleIdleClose()`, `buildSslConfig()`, and `getPoolStatus()` call meaning the `default` profile, so the current tests keep describing the default profile.
- Give each profile its own pool, idle timer, and generation counter, using the same caps and SSL rules as today.
- Put `dialect: "mysql"` on the in-memory profile record so a later change can widen that field without inventing a second registry.

**Non-Goals:**

- No `MYSQL_*_DIALECT` variable. Every profile is MySQL. Postgres is a later change.
- No per-profile query limits. `MYSQL_QUERY_*` stays process-wide.
- No change to the single-file build.

## Decisions

### Env layout

`default` is reserved and is always the unprefixed `MYSQL_*` block. Extra names come from `MYSQL_CONNECTIONS`, split on commas, trimmed. `db1` reads `MYSQL_DB1_HOST`, `MYSQL_DB1_PORT`, and the same suffixes the default profile uses (`USER`, `PASSWORD`, `SSL`, `SSL_CA`, `SSL_REJECT_UNAUTHORIZED`, `CONNECTION_LIMIT`, `IDLE_TIMEOUT_MS`). The lookup key is the lowercased name, so `DB1` and `db1` are one profile.

Missing `HOST` still means `localhost`, and a missing port still means `3306`, matching the default profile. An empty `MYSQL_CONNECTIONS` is the same as unset.

Alternative considered: a JSON or TOML file of profiles. Rejected because the server is already configured entirely by env and `.env`, and a second file format would fork the config story before Postgres needs it.

### Pools

`pool.ts` keeps a map of slots keyed by profile name. A slot holds the pool, the idle timer, and the generation. `getPool()` with no argument is `getPool("default")`. `getPoolStatus()` with no argument reports the default slot, which is what the existing lifecycle tests assert.

`buildSslConfig()` with no arguments still reads unprefixed `MYSQL_SSL*`. A prefixed call reads `MYSQL_<NAME>_SSL*`. The CA cache is keyed by file path so two profiles can use different CA files.

Idle timeout is read from that profile's own `IDLE_TIMEOUT_MS` when the timer is armed. The generation guard and the `shuttingDown` check stay, scoped to the slot. `shutdown()` ends every slot and then rejects further `getPool` calls.

Invalid `MYSQL_CONNECTIONS` (bad token, duplicate, or `default`) throws when a pool is first requested, before `createPool`. The tool handler turns that into an invalid-parameter error rather than the generic database-error text, and it does the same for an unknown `connection` argument. The unknown-name message lists the known names.

### Tools

Each tool's input schema gains optional `connection`. Handlers resolve the name and then call `getPool(name)`. Omitted means `default`. A non-string is an invalid parameter.

### Dialect field

The profile type includes `dialect: "mysql"`, set in the loader, not read from the environment. The next change replaces that constant with a per-profile driver. Nothing in the tool response exposes it.

## Risks / Trade-offs

- [A bad `MYSQL_CONNECTIONS` is only reported on the first tool call, not at process start] → The server does not connect at startup today either. The error is an invalid parameter, not a generic database failure, so the client sees the bad entry.
- [Many idle pools hold server-side connections until each idle timer fires] → Each profile keeps today's connection-limit cap and idle close. Operators list only the profiles they need.
- [Existing tests call `getPool()` and `getPoolStatus()` with no arguments] → Those entry points stay tied to `default`, and new tests cover a second profile.

## Migration Plan

Deploy is a config change. Clients that omit `connection` keep working. Rollback is removing `MYSQL_CONNECTIONS` and the prefixed variables.

## Open Questions

None.

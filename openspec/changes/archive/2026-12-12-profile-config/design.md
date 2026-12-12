# Design

## Context

See proposal.md for why. `loadConnectionProfiles` reads `MYSQL_*` at pool-creation time. `getQueryConfig` reads `MYSQL_QUERY_*` once per tool call, so every profile shares one set of limits. Tests set those variables and never read a file. `NODE_ENV=test` is set in the unit tests.

## Goals / Non-Goals

**Goals:**

- Parse the file with a small reader. No new dependency.
- Keep the env-variable loader as the fallback so the current tests stay valid.
- Put the resolved limits on the pool handle. The tool uses that, so a per-profile `max_rows` is the value the query gate sees.

**Non-Goals:**

- No new directory name. `~/.mysql-mcp-server/config.ini` stays until the rename step.
- No merging of a profile file with `MYSQL_<NAME>_*` keys. The file wins outright. `password_env` still reads `process.env`.
- Comments are full-line (`#` or `;`). A value is not scanned for an inline comment.

## Decisions

### File selection

`MYSQL_CONFIG` points at a file and fails if that path is missing. With it unset, a normal run reads `~/.mysql-mcp-server/config.ini` when the file exists. Under `NODE_ENV=test` the home file is not read unless `MYSQL_CONFIG` is set, so a developer's real config cannot change the unit tests.

### Shape

`[common]` may contain `default_profile`, the query-limit keys, and the connection keys except `title` and `description`. A profile section may contain every key except `default_profile`. Unknown keys are errors. `password` and `password_env` together are an error. `password_env` is the name of an environment variable, read after dotenv loads.

Omitted `connection` uses `default_profile` when set, otherwise a profile named `default`, otherwise the only profile. Several profiles and none of those is an error.

Built-in defaults match today's parsers: `max_rows` 1000, `timeout_ms` 30000, `max_bytes` 1048576, `max_length` 16384, `max_explain_rows` 1000000, `explain_mode` reject, `max_offset` 100000, `connection_limit` 3, `idle_timeout_ms` 300000, `dialect` mysql, `host` localhost, port 3306 or 5432.

### Help

The parameter list that the parser accepts is also the list `help` prints, with the section scope and the default. The usage text includes a short `[common]` / `[local]` example.

### Pools

`openPool` uses the profile's resolved SSL settings when the profile came from the file. Env profiles still go through `buildSslConfig`, so the existing SSL tests stay on that function. `statement_timeout` and the SELECT gate use `profile.query`.

## Risks / Trade-offs

- [A home `config.ini` changes a non-test run that still has `MYSQL_*` set] → The file is the configuration. The README says the env layout is the fallback used only when the file is absent.
- [Help text gets long] → It is the catalog of every key. `help` is the place that was asked to show it.

## Migration Plan

Drop `config.ini` in place and leave the `.env` file for secrets named by `password_env`. Removing `config.ini` restores the env profiles. No client change: omitted `connection` still means the configured default.

## Open Questions

None.

# Design

## Context

See proposal.md for why. `loadProjectEnv` already falls back from `~/.mysql-mcp-server/.env` to `~/.mysql-schema-mcp-server/.env` and warns. `configFilePath` only looks at `~/.mysql-mcp-server/config.ini`. Help text and the MCP `serverInfo.name` repeat the old command name.

## Goals / Non-Goals

**Goals:**

- One path helper chooses `~/.rosql` first and the two older directories after it, and warns once per process.
- User-facing command strings, the package `bin` map, and the install script use `rosql-mcp` and `rosql`.

**Non-Goals:**

- No GitHub repository rename.
- No removal of `MYSQL_*` profile variables.
- Archived change files keep the names they were written with.

## Decisions

### Directory order

For `config.ini`, the first existing file wins: `~/.rosql/config.ini`, then `~/.mysql-mcp-server/config.ini`, then `~/.mysql-schema-mcp-server/config.ini`. A deprecated hit logs one warning that tells the operator to move the directory to `~/.rosql`. If none exist, profiles still come from `MYSQL_*`.

For `.env`, the same order applies. If none exist, dotenv is pointed at `~/.rosql/.env` and stays quiet when the file is missing. `MYSQL_ENV` and `MYSQL_CONFIG` still override the search.

### Names

The package name is `rosql`. `bin` maps `rosql-mcp` to `dist/server.cjs` and `rosql` to `dist/cli.cjs`. The MCP handshake name is `rosql-mcp`. The stderr startup line matches.

## Risks / Trade-offs

- [Existing MCP client configs that call `mysql-mcp-server` stop launching the server] → The README upgrade section shows the new command and `mv ~/.mysql-mcp-server ~/.rosql`.
- [A home directory that has both old and new config silently prefers the new one] → That is the point of the move. The warning only fires when the new directory does not have the file.

## Migration Plan

Install the new binaries and move the config directory. Old paths keep working until that move, with a stderr warning. Rollback is installing the previous binary names.

## Open Questions

None.

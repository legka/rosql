# Design

## Context

See proposal.md for why. Tool handlers live in `src/tools.ts` and return `{ content: [{ type: "text", text }], isError? }`. They throw `McpError` for invalid parameters. `getPool` reads `process.env` when a tool runs. `src/server.ts` loads dotenv inside `main()` and only starts the MCP transport from that entry. Importing `server.ts` from a CLI would start the stdio server, because the module calls `main()` whenever `NODE_ENV` is not `test`.

## Goals / Non-Goals

**Goals:**

- One argv parser and one `executeCli` function that tests can call without spawning a process.
- Reuse `handleCallTool`. Do not reimplement SQL or catalog logic.
- Close the pool before exit so a mysql2 or pg pool does not keep the process alive.

**Non-Goals:**

- No table formatting, no REPL, no write commands.
- No subcommands on `mysql-mcp-server`.
- No new npm dependency for argv parsing.
- Step 5 still owns the copy-to-another-host proof. This change only has to emit the second bundle and install it.

## Decisions

### Entry points

`src/cli.ts` is the CLI entry. `src/env.ts` exports `loadProjectEnv()`, which resolves `MYSQL_ENV`, then `~/.mysql-mcp-server/.env`, then the deprecated `~/.mysql-schema-mcp-server/.env`, and calls `dotenv.config({ quiet: true })`. Both binaries call it from `main()`. The deprecation warning stays on stderr.

The CLI does not import `server.ts`. It imports `handleCallTool` from `tools.ts` and `shutdown` from `pool.ts`.

### Argv

Flags are stripped first: `--connection <name>`, `--connection=<name>`, and `-c <name>`. The first remaining token is the command. `show-tables` and `show-create-table` take one positional. `query` joins the remaining positionals with spaces so a quoted SQL string is one argument and an unquoted statement still works. `help`, `--help`, and `-h` print usage and do not open a pool.

### Results

`executeCli` returns `{ code, stdout, stderr }`. The binary writes those streams and `process.exit`s with `code`. Success prints `content[0].text`. `isError` and `McpError` go to stderr with code 1. Usage errors use code 2. `shutdown()` runs after every tool call, including failures, so the pool's sockets do not hold the event loop.

### Build

`npm run build` bundles `src/server.ts` to `dist/server.cjs` and `src/cli.ts` to `dist/cli.cjs`, then sets both executable. `package.json` `bin` maps `mysql-mcp-cli` to `dist/cli.cjs`. `scripts/install.sh` copies both files into the bin directory.

## Risks / Trade-offs

- [The two bundles each contain mysql2, pg, and the SQL parser] → That is the cost of two files that each run with only Node. Sharing a `node_modules` tree would bring back the install the server build exists to avoid.
- [Joining `query` positionals with spaces collapses odd whitespace] → Quoted SQL is one argv element and is unchanged. Callers who need exact spacing quote the string.

## Migration Plan

Install adds `mysql-mcp-cli` beside `mysql-mcp-server`. Existing MCP client config keeps calling `mysql-mcp-server`. Removing the CLI is deleting that one file.

## Open Questions

None.

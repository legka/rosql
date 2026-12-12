# Proposal

## Why

The server is a stdio MCP process. A terminal needs a different stdout: help, errors, and results, then exit. Putting subcommands on `mysql-mcp-server` would make that process guess which job it was started for, and the sandbox copy of the server would become a query shell. A second binary can call the same tools and leave the MCP command stdio-only.

## What Changes

- Add `mysql-mcp-cli`, a second esbuild bundle (`dist/cli.cjs`) with the same shebang and no runtime `node_modules`.
- Commands: `show-databases`, `show-tables <database>`, `show-create-table <table>`, `query <sql>`, and `help`. `--connection <name>` selects a profile. Omitting it uses `default`.
- Print a successful tool result to stdout and exit 0. Print an invalid parameter, a tool error, or a database error to stderr and exit 1. Print usage for a bad invocation and exit 2.
- Load the same env file as the server, with dotenv quiet so a status line is not written to stdout.
- `mysql-mcp-server` gains no subcommands. `scripts/install.sh` installs both files.

## Capabilities

### New Capabilities

- `cli`: the terminal command, its exit codes, and the separate bundle.

### Modified Capabilities

- None. The MCP server's tool behavior and the single-file server build stay as they are.

## Impact

- New `src/cli.ts` and `src/env.ts`. `src/server.ts` calls the shared env loader.
- `package.json` `bin` and build scripts, `scripts/install.sh`, README.
- No new runtime dependencies.

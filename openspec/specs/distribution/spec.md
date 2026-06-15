# distribution

## Purpose

Define how the mysql-mcp-server is built, packaged, and distributed so that
the resulting artifact can be installed and run as a single, self-contained
file with no surrounding project state required.

TBD — expand as additional distribution requirements are added.

## Requirements

### Requirement: Self-contained single-file build
The build SHALL produce `dist/server.cjs` as a single self-contained Node
executable: all runtime dependencies bundled in, prefixed with a
`#!/usr/bin/env node` shebang, and marked executable. The artifact SHALL run
under a bare `node` with no `node_modules` resolvable at runtime (Node
built-in modules excepted). Any dependency that cannot be statically bundled
SHALL be the documented minimal exception — kept external and shipped
alongside the artifact — so the distributed unit stays as close to a single
file as possible.

#### Scenario: Runs without node_modules
- **WHEN** `dist/server.cjs` is placed in a directory with no `node_modules`
  and started with `node dist/server.cjs`
- **THEN** it initializes the MCP stdio server (responds to an `initialize`
  request) without any `MODULE_NOT_FOUND` error

#### Scenario: Directly executable with a shebang
- **WHEN** the freshly built `dist/server.cjs` is inspected
- **THEN** its first line is `#!/usr/bin/env node` and the file has the
  executable mode bit set

### Requirement: Seedable into a sandbox as one file
The distributed artifact SHALL be usable inside an ai-sandbox golden by
copying the single `dist/server.cjs` file (no `node_modules`, no symlinks,
no npm install) to a location on `PATH` and registering it as a stdio MCP
server.

#### Scenario: Single-file copy yields a working command
- **WHEN** `dist/server.cjs` is copied to `~/.local/bin/mysql-mcp-server`
  (on `PATH`) in an environment that has `node` but no project
  `node_modules`
- **THEN** invoking `mysql-mcp-server` starts the server (no missing-module
  failure from the copy lacking dependencies)

# distribution

## Purpose

Define how the server and the CLI are built and distributed. Each shipped file is self-contained: copy it to a machine that has Node.js and it runs, with no `node_modules` beside it.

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
- **WHEN** `dist/server.cjs` is copied to `~/.local/bin/rosql-mcp`
  (on `PATH`) in an environment that has `node` but no project
  `node_modules`
- **THEN** invoking `rosql-mcp` starts the server (no missing-module
  failure from the copy lacking dependencies)

### Requirement: Both shipped files are self-contained
The build SHALL produce `dist/cli.cjs` as well as `dist/server.cjs`. Each file SHALL be a self-contained Node executable: runtime dependencies bundled in, a `#!/usr/bin/env node` shebang, and the executable bit set. Each file SHALL run from a directory that has no `node_modules` on its module resolution path. Node built-in modules are the only allowed external requires. The server's first stdout line SHALL be a JSON-RPC message.

#### Scenario: CLI help from a copy
- **WHEN** `dist/cli.cjs` is copied alone into an empty directory and invoked as `rosql help`
- **THEN** it prints usage on stdout and exits 0, with no `MODULE_NOT_FOUND` error

#### Scenario: Server initialize from a copy
- **WHEN** `dist/server.cjs` is copied alone into an empty directory and sent an MCP `initialize` request
- **THEN** the first stdout line is JSON and the response names `rosql-mcp`, with no `MODULE_NOT_FOUND` error

#### Scenario: Copied CLI reaches MySQL
- **WHEN** the copied CLI runs `show-databases` against a closed MySQL port
- **THEN** the failure is a connection error from the MySQL driver, not a missing module

#### Scenario: Copied CLI reaches Postgres
- **WHEN** the copied CLI runs `show-databases` with a Postgres profile against a closed Postgres port
- **THEN** the failure is a connection error from the Postgres driver, not a missing module

#### Scenario: Both files are directly executable
- **WHEN** the freshly built `dist/server.cjs` and `dist/cli.cjs` are inspected
- **THEN** each begins with `#!/usr/bin/env node` and has the executable bit set

### Requirement: Release tag is recorded
A `v*` release SHALL fail before install when the tag does not match `src/version.ts` and `package.json`. It SHALL also fail when `CHANGELOG.md` has no `## [version]` section for that version. A longer version, such as `3.0.10`, SHALL NOT count as a mention of `3.0.1`. Prose that names the version SHALL NOT count. `npm run release-check` SHALL run that version check for `v` plus the package version, or for the tag given after `--`, then lint, the unit tests, and the build. It SHALL NOT publish. The unit tests SHALL NOT start database containers.

#### Scenario: Changelog section is required
- **WHEN** the tag matches the source version and `CHANGELOG.md` has no `## [version]` heading for it
- **THEN** the release check exits non-zero

#### Scenario: A bad tag stops the local check
- **WHEN** `npm run release-check -- v0.0.0` runs
- **THEN** the command exits non-zero before lint

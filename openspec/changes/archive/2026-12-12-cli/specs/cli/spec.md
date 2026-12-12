# Spec Delta

## Purpose

Gives operators a terminal command that runs the same profile and tool path as the MCP server, as its own executable.

## ADDED Requirements

### Requirement: Separate CLI binary
The build SHALL produce `dist/cli.cjs` as a second self-contained executable, with a `#!/usr/bin/env node` shebang and the executable bit set. It SHALL run under Node with no `node_modules`. The installed command name SHALL be `mysql-mcp-cli`. `mysql-mcp-server` SHALL remain the stdio MCP server and SHALL NOT gain subcommands.

#### Scenario: CLI bundle is executable
- **WHEN** `dist/cli.cjs` is built
- **THEN** its first line is `#!/usr/bin/env node` and the file is executable

#### Scenario: MCP server has no subcommands
- **WHEN** `mysql-mcp-server` is started
- **THEN** it speaks MCP on stdio and does not parse a CLI command

### Requirement: Commands and profile selection
`mysql-mcp-cli` SHALL support `show-databases`, `show-tables <database>`, `show-create-table <table>`, `query <sql>`, and `help`. `--connection <name>` and `-c <name>` SHALL select a profile. Omitting the flag SHALL use the `default` profile. The commands SHALL call the same tool implementations as the MCP server.

#### Scenario: Default profile
- **WHEN** the user runs `mysql-mcp-cli show-databases` with no connection flag
- **THEN** the server's `show_databases` tool runs against the `default` profile

#### Scenario: Named profile
- **WHEN** the user runs `mysql-mcp-cli show-databases --connection pg1`
- **THEN** the tool runs against the `pg1` profile

#### Scenario: Query command
- **WHEN** the user runs `mysql-mcp-cli query` with a SQL string
- **THEN** the `run_select_query` tool receives that string

### Requirement: Exit codes and streams
A successful tool result SHALL be written to stdout and the process SHALL exit 0. An invalid parameter or a tool error SHALL be written to stderr and the process SHALL exit 1. A missing argument, an unknown command, or a bad flag SHALL print usage to stderr and the process SHALL exit 2. `help` SHALL print usage to stdout and exit 0. The env loader SHALL NOT write a dotenv status line to stdout.

#### Scenario: Success
- **WHEN** `show-databases` returns rows
- **THEN** the JSON text is on stdout and the exit code is 0

#### Scenario: Invalid parameter
- **WHEN** the profile name is unknown
- **THEN** the error text is on stderr and the exit code is 1

#### Scenario: Bad invocation
- **WHEN** the user runs `mysql-mcp-cli show-tables` without a database
- **THEN** usage is on stderr and the exit code is 2

#### Scenario: Help
- **WHEN** the user runs `mysql-mcp-cli help`
- **THEN** usage is on stdout and the exit code is 0

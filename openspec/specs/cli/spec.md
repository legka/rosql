# cli

## Purpose

Gives operators a terminal command that runs the same profile and tool path as the MCP server, as its own executable.

## Requirements

### Requirement: Separate CLI binary
The build SHALL produce `dist/cli.cjs` as a second self-contained executable, with a `#!/usr/bin/env node` shebang and the executable bit set. It SHALL run under Node with no `node_modules`. The installed command name SHALL be `rosql`. `rosql-mcp` SHALL remain the stdio MCP server and SHALL NOT gain subcommands.

#### Scenario: CLI bundle is executable
- **WHEN** `dist/cli.cjs` is built
- **THEN** its first line is `#!/usr/bin/env node` and the file is executable

#### Scenario: MCP server has no subcommands
- **WHEN** `rosql-mcp` is started
- **THEN** it speaks MCP on stdio and does not parse a CLI command

### Requirement: Commands and profile selection
`rosql` SHALL support `show-databases`, `show-tables <database>`, `show-create-table <table>`, `query <sql>`, and `help`. `--connection <name>` and `-c <name>` SHALL select a profile. Omitting the flag SHALL use the `default` profile. The commands SHALL call the same tool implementations as the MCP server.

#### Scenario: Default profile
- **WHEN** the user runs `rosql show-databases` with no connection flag
- **THEN** the server's `show_databases` tool runs against the `default` profile

#### Scenario: Named profile
- **WHEN** the user runs `rosql show-databases --connection pg1`
- **THEN** the tool runs against the `pg1` profile

#### Scenario: Query command
- **WHEN** the user runs `rosql query` with a SQL string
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
- **WHEN** the user runs `rosql show-tables` without a database
- **THEN** usage is on stderr and the exit code is 2

#### Scenario: Help
- **WHEN** the user runs `rosql help`
- **THEN** usage is on stdout and the exit code is 0

### Requirement: Profile list
`rosql profiles` SHALL print each profile's name, title, dialect, and host on stdout and exit 0. It SHALL mark the default profile. It SHALL NOT print a password, SHALL NOT open a pool, and SHALL take no arguments.

#### Scenario: Lists profiles
- **WHEN** the user runs `rosql profiles`
- **THEN** stdout contains each profile's name, dialect, and host, the default profile is marked, and no pool is opened

#### Scenario: Password stays hidden
- **WHEN** a profile has a password
- **THEN** stdout does not contain that password

#### Scenario: Extra argument
- **WHEN** the user runs `rosql profiles extra`
- **THEN** the exit code is 2

### Requirement: Verbose logging
Verbose logging SHALL be off unless `ROSQL_VERBOSE` is `1` or `true`, or the CLI is passed `--verbose` or `-v`. When on, the process SHALL write to stderr the config file path when the file is loaded, the profile name, dialect, and host when a call uses a profile, and a line when a pool opens or closes. It SHALL NOT write those lines to stdout and SHALL NOT include a password.

#### Scenario: Quiet by default
- **WHEN** `ROSQL_VERBOSE` is unset and a tool call opens a pool
- **THEN** stderr has no `rosql:` line

#### Scenario: Verbose names the file and the profile
- **WHEN** `ROSQL_VERBOSE` is `1` and a call uses a profile
- **THEN** stderr contains the config file path, the profile name, and the host, and does not contain the password

### Requirement: Command help
`rosql <command> --help`, `rosql <command> -h`, and `rosql help <command>` SHALL print that command's usage on stdout and exit 0. They SHALL NOT open a pool, SHALL NOT require the command's arguments, and SHALL NOT print the config catalog. `rosql help` and `rosql --help` SHALL still print the full usage, including the config section. An unknown command with `--help` SHALL exit 2. `rosql encrypt-password --help` SHALL NOT read a password from stdin.

#### Scenario: One command
- **WHEN** the user runs `rosql show-tables --help`
- **THEN** stdout contains the show-tables usage, the exit code is 0, and no pool is opened

#### Scenario: Help topic
- **WHEN** the user runs `rosql help query`
- **THEN** stdout contains the query usage and does not contain `[common]`

#### Scenario: Unknown command
- **WHEN** the user runs `rosql drop-database --help`
- **THEN** the exit code is 2

### Requirement: Version command
`rosql version`, `rosql --version`, and `rosql -V` SHALL print `rosql` and the package version on stdout and exit 0. They SHALL NOT open a pool. The version text SHALL be the same value the MCP server reports as `serverInfo.version`. Extra arguments SHALL exit 2.

#### Scenario: Version command
- **WHEN** the user runs `rosql version`
- **THEN** stdout is `rosql` followed by the package version, the exit code is 0, and no pool is opened

#### Scenario: Extra argument
- **WHEN** the user runs `rosql version extra`
- **THEN** the exit code is 2

# cli

## Purpose

Gives operators a terminal command that runs the same profile and tool path as the MCP server, as its own executable.

## Requirements

### Requirement: Separate CLI binary
The build SHALL produce `dist/cli.cjs` as a second self-contained executable, with a `#!/usr/bin/env node` shebang and the executable bit set. It SHALL run under Node with no `node_modules`. The installed command name SHALL be `rosql`. `rosql-mcp` SHALL remain the stdio MCP server and SHALL NOT gain subcommands; its only arguments SHALL be the help and version flags.

#### Scenario: CLI bundle is executable
- **WHEN** `dist/cli.cjs` is built
- **THEN** its first line is `#!/usr/bin/env node` and the file is executable

#### Scenario: MCP server has no subcommands
- **WHEN** `rosql-mcp` is started with no arguments
- **THEN** it speaks MCP on stdio and does not parse a CLI command

### Requirement: Commands and profile selection
`rosql` SHALL support `list-profiles`, `list-schemas`, `list-tables <schema>`, `describe-table <schema.table>`, `run-query [sql]`, `encrypt-password`, `print-skill`, `help [command|config]`, and `version`. `--profile <name>` and `-p <name>` SHALL select a profile. Omitting the flag SHALL use the default profile. The tool commands SHALL call the same tool implementations as the MCP server. `--connection` and `-c` SHALL exit 2 with a message that says to use `--profile`.

#### Scenario: Default profile
- **WHEN** the user runs `rosql list-schemas` with no profile flag
- **THEN** the `list_schemas` tool runs against the default profile

#### Scenario: Named profile
- **WHEN** the user runs `rosql list-schemas --profile pg1`
- **THEN** the tool runs against the `pg1` profile

#### Scenario: Query command
- **WHEN** the user runs `rosql run-query` with a SQL string
- **THEN** the `run_query` tool receives that string

#### Scenario: Old flag
- **WHEN** the user runs `rosql list-schemas --connection pg1`
- **THEN** stderr says to use `--profile` and the exit code is 2

### Requirement: Exit codes and streams
A successful tool result SHALL be written to stdout and the process SHALL exit 0. An invalid parameter or a tool error SHALL be written to stderr and the process SHALL exit 1. A missing argument, an unknown command, or a bad flag SHALL print usage to stderr and the process SHALL exit 2. `help` SHALL print usage to stdout and exit 0. The env loader SHALL NOT write a dotenv status line to stdout.

#### Scenario: Success
- **WHEN** `list-schemas` returns schemas
- **THEN** the JSON text is on stdout and the exit code is 0

#### Scenario: Invalid parameter
- **WHEN** the profile name is unknown
- **THEN** the error text is on stderr and the exit code is 1

#### Scenario: Bad invocation
- **WHEN** the user runs `rosql list-tables` without a schema
- **THEN** usage is on stderr and the exit code is 2

#### Scenario: Help
- **WHEN** the user runs `rosql help`
- **THEN** usage is on stdout and the exit code is 0

### Requirement: Profile list
`rosql list-profiles` SHALL print the `list_profiles` tool result on stdout and exit 0. It SHALL NOT print a password, SHALL NOT open a pool, and SHALL take no arguments.

#### Scenario: Lists profiles
- **WHEN** the user runs `rosql list-profiles`
- **THEN** stdout is the JSON array from `list_profiles`, including each profile's description and default flag, and no pool is opened

#### Scenario: Password stays hidden
- **WHEN** a profile has a password
- **THEN** stdout does not contain that password

#### Scenario: Extra argument
- **WHEN** the user runs `rosql list-profiles extra`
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
`rosql <command> --help`, `rosql <command> -h`, and `rosql help <command>` SHALL print that command's usage on stdout and exit 0. They SHALL NOT open a pool, SHALL NOT require the command's arguments, and SHALL NOT print the config reference. `rosql help config` SHALL print the config reference. An unknown command or topic with `--help` or after `help` SHALL exit 2. `rosql encrypt-password --help` and `rosql run-query --help` SHALL NOT read stdin.

#### Scenario: One command
- **WHEN** the user runs `rosql list-tables --help`
- **THEN** stdout contains the list-tables usage, the exit code is 0, and no pool is opened

#### Scenario: Help topic
- **WHEN** the user runs `rosql help run-query`
- **THEN** stdout contains the run-query usage and does not contain `[common]`

#### Scenario: Unknown command
- **WHEN** the user runs `rosql drop-schema --help`
- **THEN** the exit code is 2

### Requirement: Version command
`rosql version`, `rosql --version`, and `rosql -V` SHALL print `rosql` and the package version on stdout and exit 0. They SHALL NOT open a pool. The version text SHALL be the same value the MCP server reports as `serverInfo.version`. Extra arguments SHALL exit 2.

#### Scenario: Version command
- **WHEN** the user runs `rosql version`
- **THEN** stdout is `rosql` followed by the package version, the exit code is 0, and no pool is opened

#### Scenario: Extra argument
- **WHEN** the user runs `rosql version extra`
- **THEN** the exit code is 2

### Requirement: Main help
`rosql help` and `rosql --help` SHALL print, on stdout with exit 0, the usage line, the commands in three groups (Explore and query: the tool commands; Setup: `encrypt-password`, `print-skill`; Other: `help`, `version`) with a one-line summary for each command, the global flags, the config file search order in at most three lines, and a pointer to `rosql help config`. They SHALL NOT print the config parameter list.

#### Scenario: Grouped commands with summaries
- **WHEN** the user runs `rosql help`
- **THEN** stdout lists every command with a summary, contains `rosql help config`, and does not contain `max_rows`

### Requirement: Command help names the tool
The help for a tool command SHALL name the MCP tool it calls.

#### Scenario: run-query help
- **WHEN** the user runs `rosql run-query --help`
- **THEN** stdout contains `run_query`

### Requirement: Query from stdin
`rosql run-query` SHALL read the SQL from stdin when it is given no SQL argument or the argument `-`. Empty stdin SHALL print usage to stderr and exit 2. `rosql run-query --help` SHALL NOT read stdin.

#### Scenario: Heredoc
- **WHEN** the user runs `rosql run-query` with `SELECT 'a;b' AS x FROM app.users` on stdin
- **THEN** the `run_query` tool receives that SQL unchanged

#### Scenario: Empty stdin
- **WHEN** the user runs `rosql run-query` with empty stdin
- **THEN** usage is on stderr and the exit code is 2

### Requirement: MCP server help and version flags
`rosql-mcp --help` and `rosql-mcp -h` SHALL print what the server is, that an MCP client starts it over stdio, and that `rosql help` and `rosql help config` document the commands and the config file, then exit 0. `rosql-mcp --version` and `rosql-mcp -V` SHALL print `rosql-mcp` and the package version and exit 0. Any other argument SHALL print that help to stderr and exit 2. Neither flag SHALL read the config file or open a pool.

#### Scenario: Help in a terminal
- **WHEN** the user runs `rosql-mcp --help`
- **THEN** stdout names `rosql help config`, the exit code is 0, and no MCP message is written

#### Scenario: Unknown argument
- **WHEN** the user runs `rosql-mcp list-tables`
- **THEN** the exit code is 2

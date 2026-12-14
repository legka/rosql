# interface-conventions Specification

## Purpose

Keeps rosql's MCP tools, CLI commands, arguments, outputs, messages, and docs on one vocabulary and one naming scheme, so a new feature looks like it was designed with the rest.

## Requirements

### Requirement: Vocabulary
User-facing text SHALL use *profile* for a configured database login, *schema* for a MySQL database or a Postgres schema, *table* for a table or view written `schema.table`, and *query* for one read-only `SELECT`. It SHALL NOT use *connection* for a profile or *database* for a schema. User-facing text covers tool names and descriptions, argument names, server instructions, CLI help, error messages, the skill, and the README.

#### Scenario: Unknown profile message
- **WHEN** a call names a profile that is not configured
- **THEN** the error says `Unknown profile` and lists the configured profile names

#### Scenario: Help uses the vocabulary
- **WHEN** the user runs `rosql help`
- **THEN** stdout contains `--profile` and `schema.table` and does not contain `--connection`

### Requirement: Tool names
Every MCP tool name SHALL be `verb_noun` in snake case. The verbs SHALL be `list` for a collection, `describe` for one object, and `run` for executing a query.

#### Scenario: Tool list
- **WHEN** a client lists tools
- **THEN** the names are exactly `list_profiles`, `list_schemas`, `list_tables`, `describe_table`, and `run_query`

### Requirement: CLI mirrors the tools
For every MCP tool there SHALL be a `rosql` command whose name is the tool name with `-` in place of `_`, which calls that tool and takes the tool's required arguments as positional arguments in the order the tool lists them. CLI-only commands SHALL also be `verb-noun`, except `help` and `version`.

#### Scenario: Every tool has a command
- **WHEN** the test suite compares the tool list with the CLI command list
- **THEN** each tool name with `_` replaced by `-` is a CLI command that calls that tool

#### Scenario: Positional argument
- **WHEN** the user runs `rosql list-tables app`
- **THEN** the `list_tables` tool receives `schema` set to `app`

### Requirement: Profile argument
Every tool that reads a database SHALL take an optional string argument `profile`, and the CLI SHALL take `--profile <name>` and `-p <name>` for the same value. Omitting it SHALL select the default profile.

#### Scenario: CLI flag
- **WHEN** the user runs `rosql list-schemas -p pg1`
- **THEN** `list_schemas` runs with `profile` set to `pg1`

### Requirement: Unknown arguments are rejected
A tool call with an argument its input schema does not list SHALL fail as an invalid parameter that names the argument. Every input schema SHALL set `additionalProperties` to `false`. The CLI SHALL exit 2 on a flag it does not know.

#### Scenario: Misspelled argument
- **WHEN** a client calls `list_tables` with `schema` set to `app` and `scheme` set to `app`
- **THEN** the call fails as an invalid parameter and the message names `scheme`

### Requirement: Table references
Every tool argument and every query SHALL name a table as `schema.table` on both dialects. An unqualified table SHALL fail as an invalid parameter with a message that asks for `schema.table`.

#### Scenario: Unqualified table on MySQL
- **WHEN** `describe_table` is called with `table` set to `users` on a MySQL profile
- **THEN** the call fails as an invalid parameter and the message contains `schema.table`

### Requirement: JSON results
Every tool SHALL return one text block holding JSON. A tool SHALL return the same JSON shape on MySQL and Postgres profiles. For a tool command, `rosql` SHALL print exactly that JSON on stdout.

#### Scenario: CLI prints the tool result
- **WHEN** the user runs `rosql list-profiles`
- **THEN** stdout parses as JSON and equals the `list_profiles` tool result

#### Scenario: Same shape on both dialects
- **WHEN** `list_schemas` runs on a MySQL profile and on a Postgres profile
- **THEN** both results are arrays of objects with the key `name` and no other key

### Requirement: Server instructions
The MCP server SHALL send `instructions` in its `initialize` result. They SHALL define the vocabulary, say to call `list_profiles` before choosing a profile, give the order `list_schemas`, `list_tables`, `describe_table`, `run_query`, state the `schema.table` rule, and state that a query the plan shows as a full scan or as too large is rejected unless the profile sets `explain_mode = warn`.

#### Scenario: Instructions name every tool
- **WHEN** a client sends `initialize`
- **THEN** the result's `instructions` contain the name of every listed tool and `schema.table`

### Requirement: Tool descriptions state dialect differences
A tool description SHALL state every way the tool behaves differently on MySQL and Postgres. `run_query`'s description SHALL state the full-scan and estimated-rows policy and SHALL tell the caller to filter on indexed columns, which `describe_table` reports.

#### Scenario: run_query description
- **WHEN** a client lists tools
- **THEN** the `run_query` description mentions full scans and `describe_table`

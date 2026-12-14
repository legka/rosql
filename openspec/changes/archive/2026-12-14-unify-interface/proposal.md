# Proposal

## Why

rosql's surface was built in layers: MySQL tools first, then named connections, Postgres, a CLI, a config file, a rename, and profile listing. Each layer kept the previous layer's words. So a profile is called `connection` in the arguments, a schema is called `database`, the CLI says `query` and `profiles` where the tools say `run_select_query` and `list_profiles`, the two dialects return differently shaped JSON for the same tool, config keys follow three naming styles, and the main help is mostly a config reference. There is one user, so 3.1.0 can replace all of it with one design in a single release, instead of adding a fourth set of words.

## What Changes

- **BREAKING** One vocabulary: *profile* (a configured database login), *schema* (a MySQL database or a Postgres schema), *table* (always written `schema.table`), *query* (one read-only `SELECT`). Every name, argument, message, help page, and doc uses only these words.
- **BREAKING** MCP tools are named `verb_noun`, and each CLI command is the tool name with `-` for `_`:

  | 3.0 tool | 3.0 CLI | 3.1 tool | 3.1 CLI |
  |---|---|---|---|
  | `list_profiles` | `profiles` | `list_profiles` | `rosql list-profiles` |
  | `show_databases` | `show-databases` | `list_schemas` | `rosql list-schemas` |
  | `show_tables` | `show-tables <database>` | `list_tables` | `rosql list-tables <schema>` |
  | `show_create_table` | `show-create-table <table>` | `describe_table` | `rosql describe-table <schema.table>` |
  | `run_select_query` | `query <sql>` | `run_query` | `rosql run-query [sql]` |

- **BREAKING** The profile argument is `profile` (MCP) and `--profile` / `-p` (CLI), replacing `connection`, `--connection`, and `-c`. `list_tables` takes `schema`. `describe_table` takes `table` as `schema.table` on both dialects.
- **BREAKING** Outputs are one JSON shape per tool on both dialects. `list_schemas` returns `[{ name }]` without system schemas. `list_tables` returns `[{ name, type }]`. `describe_table` returns columns, primary key, indexes, and foreign keys instead of `CREATE TABLE` text, which on Postgres was a partial reconstruction. The CLI prints the tool's JSON for every tool command, `list-profiles` included.
- `rosql run-query` reads the SQL from stdin when no SQL argument is given or the argument is `-`.
- **BREAKING** Help: `rosql help` lists commands in groups with a one-line summary each, and points to `rosql help config` for the config file reference. Each command's help names its MCP tool. `rosql-mcp --help` and `--version` print a short text and exit instead of starting the server.
- The MCP server sends `instructions` on `initialize`: the vocabulary, the order in which to call the tools, the `schema.table` rule, and the full-scan policy. Tool descriptions state each dialect difference that remains.
- **BREAKING** Config limit keys follow two patterns: limits are `max_*`, timeouts are `*_timeout_ms`. `connection_limit` → `max_connections`, `max_bytes` → `max_result_bytes`, `max_length` → `max_sql_length`, `timeout_ms` → `query_timeout_ms`. An old key fails configuration with a message naming the new key.
- **BREAKING** Legacy is removed: `~/.mysql-mcp-server` and `~/.mysql-schema-mcp-server` are no longer read, and the `MYSQL_CONFIG` / `MYSQL_ENV` warnings are gone.
- The agent skill moves from `.grok/skills/rosql/` to `skills/rosql/SKILL.md`, is bundled into the CLI, and is printed by `rosql print-skill`. It covers the CLI and the MCP tools with the same words.
- A new `interface-conventions` spec records the vocabulary and naming rules, and tests enforce them: every tool has a matching command, and the help, server instructions, and skill name every tool.
- Version 3.1.0. `CHANGELOG.md` carries the rename table above as the upgrade guide, and the README's "Upgrading to rosql" section is replaced by it.

## Capabilities

### New Capabilities

- `interface-conventions`: the shared vocabulary, the `verb_noun` naming rule and the CLI mirror rule, JSON output, and the MCP server's instructions and tool descriptions.
- `catalog-tools`: `list_schemas`, `list_tables`, and `describe_table`, with one output shape on both dialects.
- `agent-skill`: where the skill lives, how it ships, and what it must cover.

### Modified Capabilities

- `connections`: `connection` becomes `profile`; `list_profiles` wording follows.
- `cli`: commands mirror the tools, `--profile`, JSON for `list-profiles`, grouped main help, `help config`, `run-query` from stdin, `rosql-mcp --help`/`--version`.
- `postgres`: catalog behaviour moves to `catalog-tools`; `run_query` naming; stale `MYSQL_QUERY_*` names in the spec become the config keys.
- `profile-config`: renamed limit keys, legacy directories and retired variables removed, config reference under `rosql help config`.
- `distribution`: the copy test uses `list-schemas`.
- `integration-tests`: live checks use the new tools and outputs.

## Impact

- Code: `src/tools.ts` (names, arguments, outputs, descriptions, `describe_table` queries), `src/server.ts` (instructions, `--help`/`--version`), `src/cli.ts` (commands, flags, help, stdin, `print-skill`), `src/profile-file.ts` and `src/config.ts` (key names, legacy paths), `src/env.ts` (retired-variable warnings), `src/pool.ts` (error wording).
- Tests: every suite that names a tool, a command, `connection`, or a renamed key; new convention tests.
- Docs: README, `CHANGELOG.md`, `ROADMAP.md`, the skill.
- Users: MCP client permission rules that name `mcp__rosql__show_tables` and the like must be updated, and config files using the old keys must be edited. Both fail loudly, not silently.
- Not included: roadmap item 21 (trusting a project config), which stays open.

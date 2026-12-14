# Design

## Context

See proposal.md for why. The requirements are in `specs/`; the rules every later change must follow are in `specs/interface-conventions/spec.md`. Today the surface is defined in several places that do not know about each other: `TOOL_DEFINITIONS` and `handleCallTool` in `src/tools.ts`, a hand-written command parser, usage strings, and per-command help in `src/cli.ts`, `CONFIG_FIELDS` in `src/profile-file.ts`, and the skill under `.grok/`. Each place repeats names, which is how they drifted apart.

## Goals / Non-Goals

**Goals:**
- One vocabulary and one naming rule, applied everywhere a user or an agent reads.
- Each name defined once in code, with everything else derived from it or checked against it by a test.
- Old names fail loudly. Nothing old is silently accepted and sent to the wrong place.

**Non-Goals:**
- Aliases for old tool names, command names, or config keys. There is one user; aliases would be the next layer of drift.
- Renaming spec capabilities (`connections` keeps its directory name) or internal identifiers that users never see, except where an error message shows them.
- Roadmap item 21 (trusting a project config).
- New query features beyond `describe_table`.

## Decisions

### Vocabulary: "schema", not "database"

A MySQL database and a Postgres schema play the same role: the name before the dot. MySQL itself treats `SCHEMA` as a synonym for `DATABASE`. Postgres also has a real database, which is the profile's `database` key. Calling both the MySQL database and the Postgres schema "database" made `show_tables(database)` mean two things. "Schema" means one thing on both dialects, and the `database` config key keeps its literal Postgres meaning.

Alternative considered: keep "database" and explain the Postgres case in every description. Rejected: that is how it is now, and every description carries a caveat.

### Names: `verb_noun` tools, CLI mirrors them exactly

Tools: `list_profiles`, `list_schemas`, `list_tables`, `describe_table`, `run_query`. Commands: the same names with dashes. CLI-only commands follow the same `verb-noun` rule (`encrypt-password`, `print-skill`), except the universal `help` and `version`.

Alternatives considered:
- Short CLI names (`rosql tables app`, `rosql query`). Shorter to type, but each operation then has two names, and the help, skill, and README need a mapping table. That table is what drifted in 3.x.
- Noun-verb subcommands (`rosql tables list`). Needs a nested parser for five operations and still does not match the tool names.

### One command table derived from the tool definitions

`TOOL_DEFINITIONS` gains, per tool, a one-line `summary` used by the CLI help. `src/cli.ts` builds its tool commands from `TOOL_DEFINITIONS`: the command name is the tool name with dashes, the positional arguments are the tool's `required` properties in order, and the help names the tool. CLI-only commands live in a small table beside it with the same fields. The parser, the main help, and the per-command help all read that table, so a tool added later gets its command and help without new code. A convention test asserts the mirror rule and the vocabulary (no `connection`, no `--connection`, no `database` for a schema) across tool descriptions, server instructions, CLI help, and the skill.

### Strict arguments

Every input schema sets `additionalProperties: false`. `handleCallTool` checks the arguments against the schema's property names before it dispatches, and fails with `InvalidParams` naming the first unknown argument. `connection` gets its own message ("use profile"), because an agent trained on 3.x will send it, and before this change it would have been ignored and the call would have run against the default profile, which is the wrong database. The check lives in one place for all tools, `list_profiles` included.

### Normalized outputs

Each handler maps driver rows to the spec's shape, so the MySQL and Postgres paths return identical keys. Sorting is done in SQL. System schemas are filtered in SQL with a per-dialect list.

`list_tables` reads `information_schema.tables` on MySQL (`BASE TABLE` → `table`, `VIEW` → `view`) and `pg_class` on Postgres (`r`, `p` → `table`; `v` → `view`; `m` → `materialized_view`; `f` → `foreign_table`). An empty result is checked against the schema list, so an unknown schema is an error, not `[]`.

### `describe_table` replaces `show_create_table`

The CREATE TABLE text on Postgres was built from `pg_attribute` and `pg_constraint`, and left out defaults and indexes. Agents mostly need columns, keys, and, because `run_query` rejects full scans, the indexes. A structured result gives the same information on both dialects.

- MySQL: `information_schema.columns` (`COLUMN_TYPE`, `IS_NULLABLE`, `COLUMN_DEFAULT`, `COLUMN_COMMENT`), `information_schema.statistics` for indexes (functional indexes use `EXPRESSION`), `key_column_usage` joined to `referential_constraints` for foreign keys. An empty comment becomes `null`.
- Postgres: `pg_attribute` with `format_type`, `pg_get_expr(adbin)` for defaults and `col_description` for comments; `pg_index` with `pg_get_indexdef(indexrelid, k, true)` per key column, so an expression index shows its expression; `pg_constraint` with `contype = 'f'` for foreign keys. Postgres reads `pg_catalog` rather than `information_schema`, because `information_schema` has no indexes and hides columns the user cannot select.
- No columns found means the table does not exist: `InvalidParams` naming `schema.table`.

Alternative considered: keep `show_create_table` beside `describe_table`. Rejected: two tools for one question, and the Postgres text would still be partial.

### CLI prints tool JSON

Every tool command prints the tool's JSON text unchanged, so a script, an agent, and the MCP client see one format. `rosql list-profiles` loses its text table. A `--table` or `--json` flag was considered and rejected: one format means one thing to document and test, and `jq` covers display.

### `run-query` from stdin

With no SQL argument, or with `-`, the CLI reads stdin, using the same path `encrypt-password` uses (`cliReadsStdin` grows to cover both commands). Shell quoting of SQL with `'...'` literals is the most common way an agent's call goes wrong. A heredoc avoids it.

### Help

Main help: usage, three groups (Explore and query; Setup; Other) with one summary per command, the flags, three lines on where the config file is found, and "`rosql help config` describes the file". `rosql help config` prints what the main help prints today after the flags. `help <topic>` accepts every command name plus `config`.

### MCP server

`src/server.ts` reads `process.argv` before it connects the transport: none → serve; `--help`/`-h` → help text on stdout, exit 0; `--version`/`-V` → `rosql-mcp <version>`, exit 0; anything else → help on stderr, exit 2. The `instructions` string is a constant beside `TOOL_DEFINITIONS`, and the convention test checks that it names every tool.

### Config keys

`CONFIG_FIELDS` gets the new names. A `RENAMED_KEYS` map (`connection_limit` → `max_connections`, `timeout_ms` → `query_timeout_ms`, `max_bytes` → `max_result_bytes`, `max_length` → `max_sql_length`) is consulted only when a key is unknown, to produce "`timeout_ms` was renamed to `query_timeout_ms`". The map exists for this one release's upgrade and is not a compatibility layer: an old key never loads.

### Legacy removal

`chooseConfigFile` loses its deprecated-path list and warning; `resolveConfigFile` checks `ROSQL_CONFIG`, `./.rosql/config.ini`, `~/.rosql/config.ini`, nothing else. `noteRetiredOverrides` and its calls go. The README's "Upgrading to rosql" section is replaced by the 3.1 upgrade table.

### Skill

`skills/rosql/SKILL.md` is the source. `scripts/embed-skill.mjs` writes it into `src/skill-text.ts` as one exported string, run by `npm run build` before esbuild, and the generated file is committed. A unit test fails when `src/skill-text.ts` does not match `SKILL.md`, so the two cannot drift. Alternative considered: esbuild's `--loader:.md=text`. Rejected: `tsx`, which the integration suite uses to run `src/cli.ts`, and vitest cannot import `.md` as text without extra loaders in each tool. The skill is rewritten for the new names: when to use MCP versus the CLI, the call order, the `schema.table` rule, the full-scan policy, reading `meta.truncated`, `run-query` with a heredoc, password rules, and a pointer to `rosql help config`. The README gains "Install the agent skill": `mkdir -p <skills-dir>/rosql && rosql print-skill > <skills-dir>/rosql/SKILL.md`, without per-agent paths, for the same reason the MCP registration section names no client.

### Release

Version 3.1.0 in `package.json` and `src/version.ts`, released from `release-3.1.x`. The changes break 3.0 callers, which semver would put in a major version; the owner is the only user and chose 3.1. `master` stays at the latest release until 3.1.0 is tagged. The unreleased `list_profiles` changelog entry folds into the 3.1.0 section, which leads with the rename table. The section is dated when the tag is cut, as the release check requires.

## Risks / Trade-offs

- [MCP client permission rules and saved prompts name 3.0 tools] → They stop matching. The changelog lists every old and new name, and an old tool name fails with `Unknown tool`, so nothing runs against the wrong target.
- [`describe_table` needs two dialect-specific catalog queries that the mocked unit suite cannot prove correct] → The integration suite describes the fixture table on both servers. The fixture gains an index and a foreign key so `indexes` and `foreign_keys` are checked live.
- [MySQL `information_schema` can be slow on servers with many tables] → Every catalog query filters by schema and, for `describe_table`, by table name, which MySQL can serve without opening every table.
- [Hiding system schemas hides something a user wants] → `run_query` can still read `information_schema` and `pg_catalog` tables directly. `list_tables` still accepts a system schema name when asked.
- [Strict arguments reject a client that sends extra metadata arguments] → No client in use does. If one appears, the error names the argument.
- [This is a large change for one release] → The tasks are grouped so each group leaves `npm run release-check` green, and the convention test lands first so every later group is checked against the rules as it goes.

---
name: rosql
description: >
  Read MySQL and Postgres through rosql: list profiles, schemas, and tables,
  describe a table, and run one read-only SELECT. Use when the user asks about
  the data or structure of a database that rosql is configured for, when the
  rosql MCP tools (list_profiles, list_schemas, list_tables, describe_table,
  run_query) are available, or when the rosql command is installed.
---

# rosql

rosql gives read-only access to MySQL and Postgres. The same five operations are MCP tools, served by `rosql-mcp`, and `rosql` commands.

Use the MCP tools when they are available. Otherwise run the `rosql` command. Do not start `rosql-mcp` yourself: an MCP client starts it.

## Words

- **profile**: a configured database login. Choose one with the `profile` argument (MCP) or `--profile <name>` / `-p <name>` (CLI). Omit it to use the default profile.
- **schema**: a MySQL database or a Postgres schema.
- **table**: always written `schema.table`, on both dialects.

## Operations

| Operation | MCP tool | CLI |
|---|---|---|
| List the profiles | `list_profiles` | `rosql list-profiles` |
| List the schemas | `list_schemas` | `rosql list-schemas` |
| List the tables and views in a schema | `list_tables` | `rosql list-tables <schema>` |
| Describe a table: columns, primary key, indexes, foreign keys | `describe_table` | `rosql describe-table <schema.table>` |
| Run one read-only SELECT | `run_query` | `rosql run-query [sql]` |

Every operation returns JSON, and the CLI prints exactly the tool's JSON. `rosql <command> --help` shows one command and its result shape.

## Workflow

1. `list_profiles`. Each entry has `name`, `title`, `description`, `dialect`, `host`, and `default`. Pick the profile whose title and description match the user's request.
2. `list_schemas`, then `list_tables` for a schema, then `describe_table` for each table you will query.
3. `run_query` with one SELECT.

## Writing a query

- One statement, `SELECT` only. Write every table as `schema.table`.
- The server EXPLAINs the query first. Unless the profile sets `explain_mode = warn`, a full table scan, or a plan estimated to examine too many rows, is rejected. Filter on the primary key or an indexed column from `describe_table`, and add `LIMIT`. If the query is still rejected, tell the user instead of working around the check.
- The result is `{ rows, meta }`. `meta.truncated` true means the rows are incomplete. `meta.columns` names the columns when `rows` is empty. `meta.explain` is the preflight plan, not a request to run `EXPLAIN` yourself.
- From a shell, pass the SQL on stdin so quotes inside it need no escaping:

  ```bash
  rosql run-query --profile app <<'SQL'
  SELECT id, email FROM app.users WHERE id = 42
  SQL
  ```

## Errors

- `Unknown profile`: the message lists the configured profile names.
- `Unknown schema` or `Unknown table`: check `list_schemas` and `list_tables`.
- `schema.table` in the message: qualify the table.
- CLI exit codes: 0 success, 1 tool or parameter error on stderr, 2 bad command line.

## Config

Profiles come only from a config file: `ROSQL_CONFIG`, otherwise `./.rosql/config.ini`, otherwise `~/.rosql/config.ini`. `[common]` holds `default_profile` and shared limits; every other section is a profile. Run `rosql help config` for the full reference before you edit the file.

- Never invent a password, and never print one or copy it into chat, logs, or a commit.
- A profile sets exactly one of `password`, `password_env`, `password_base64`, or `password_encrypted`.
- `password_encrypted` needs a key the operator creates and keeps; `rosql encrypt-password --help` explains it. Never put the key in `config.ini`.
- `ROSQL_VERBOSE=1` or `rosql --verbose` logs on stderr which config file and profile are used.

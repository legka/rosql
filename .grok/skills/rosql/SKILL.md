---
name: rosql
description: >
  Inspect MySQL and Postgres through rosql, the read-only SQL tools.
  Use when the user asks to list databases or schemas, show tables, show
  CREATE TABLE, or run a SELECT, or when rosql-mcp tools or the rosql CLI
  are available. Use when the user runs /rosql.
---

# rosql

rosql is read-only SQL for MySQL and Postgres. One set of operations, two ways to call them.

Use the MCP tools when they are available. Otherwise use the `rosql` command. Do not start `rosql-mcp` yourself; an MCP client owns that process.

## Call

| Operation | MCP tool | CLI |
|---|---|---|
| List profiles (no password) | `list_profiles` | `rosql profiles` |
| List databases (MySQL) or schemas (Postgres) | `show_databases` | `rosql show-databases` |
| List tables | `show_tables` | `rosql show-tables <database>` |
| Show CREATE TABLE | `show_create_table` | `rosql show-create-table <table>` |
| Run one SELECT | `run_select_query` | `rosql query '<sql>'` |

Pass `connection` / `--connection <id>` to pick a profile; `list_profiles` gives the ids. Omit it to use the default profile. A project `./.rosql/config.ini` is used when it exists, otherwise `~/.rosql/config.ini`. `ROSQL_CONFIG` overrides both.

`list_profiles` returns name, title, description, dialect, host, and the default flag as JSON. `rosql profiles` prints name, title, dialect, and host. Neither shows a password. `ROSQL_VERBOSE=1` or `rosql --verbose` logs the config file, the profile, and pool open or close on stderr. It stays off by default. `rosql <command> --help` prints that command. `rosql help` also prints the config file.

On Postgres, the `database` argument is a schema name. `show_create_table` requires `schema.table`.

## SELECT

Qualify every table. MySQL uses `database.table`. Postgres uses `schema.table`. One statement. Only `SELECT`.

The result is JSON: `{ rows, meta }`. `meta.truncated` means the rows are incomplete. `meta.columns` names the columns when `rows` is empty. `meta.explain` is the preflight plan, not a request to run `EXPLAIN` yourself.

## Config

Profiles come only from the config file. `ROSQL_CONFIG` selects the file. Otherwise `./.rosql/config.ini` is used when it exists, then `~/.rosql/config.ini`. A missing file is an error. `MYSQL_CONFIG` is retired. `password_env` reads `.env` beside the config file, or the file named by `ROSQL_ENV`. `[common]` holds `default_profile` and shared limits. Connection settings (`dialect`, `host`, `port`, `database`, `user`, password sources, `password_key_env`, `ssl`, `ssl_ca`, `ssl_reject_unauthorized`) belong only on a profile, along with `title` and `description`. `rosql help` lists every parameter and its scope.

A password is one of `password`, `password_env`, `password_base64`, or `password_encrypted`. Do not invent a password or print one. The operator creates `ROSQL_KEY` with `openssl rand -base64 32`, keeps that key permanently in the process environment, in `.env` beside the config file, or in the file named by `ROSQL_ENV`, then runs `printf '%s' 'password' | rosql encrypt-password` and stores the `v1:` token as `password_encrypted`. The command does not create a key. Do not put the key in `config.ini`.

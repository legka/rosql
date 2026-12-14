# rosql

A read-only SQL MCP server (`rosql-mcp`) and CLI (`rosql`) for MySQL and Postgres.

Requires Node.js 18+ (that is the only runtime requirement).

## Build the self-contained executable

**This is the point of the project: you end up with self-contained executables
on your `PATH`, and nothing else.** Every runtime dependency
(`@modelcontextprotocol/sdk`, `mysql2`, `pg`, `node-sql-parser`, `dotenv`)
is bundled into each file, each carries a `#!/usr/bin/env node` shebang, and
each is marked executable. They run under a bare `node` with **no `node_modules`
present**. `rosql-mcp` is the stdio MCP server. `rosql` is the
terminal command.

```bash
rosql-mcp   # starts the stdio MCP server
rosql help
rosql list-tables --help
rosql version
```

### The one command

```bash
git clone https://github.com/legka/rosql.git ~/rosql
cd ~/rosql
scripts/install.sh          # or: npm run install:bin
```

That script does the whole job: installs the build dependencies, bundles the
sources, installs `~/.local/bin/rosql-mcp` and `~/.local/bin/rosql`,
then **deletes `node_modules`** — because neither file needs it at runtime.

Options:

```bash
scripts/install.sh --bin-dir ~/bin     # install somewhere else (or BIN_DIR=...)
scripts/install.sh --keep-node-modules # keep deps around for development
scripts/install.sh --no-build          # just install already-built dist/server.cjs and dist/cli.cjs
```

Re-run the script to upgrade. To uninstall, delete both files
(`rm ~/.local/bin/rosql-mcp ~/.local/bin/rosql`).

### Building it by hand

`npm run build` writes the bundle to `dist/server.cjs`; that file *is* the
executable — it just gets its final name when you put it on your `PATH`:

```bash
npm install          # build-time only
npm run build        # bundles everything into dist/server.cjs
rm -rf node_modules  # optional: the bundle does not need it

cp dist/server.cjs ~/.local/bin/rosql-mcp   # installed name
rosql-mcp                                   # starts the stdio MCP server
```

Make sure the target directory is on your `PATH` (`~/.local/bin` is the XDG
default; add `export PATH="$HOME/.local/bin:$PATH"` to your shell rc if not):

```bash
echo "$PATH" | tr ':' '\n' | grep -q "$HOME/.local/bin" \
  || echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc
```

### Build details

The default build emits **only** `dist/server.cjs` and `dist/cli.cjs` (no
source maps), so each file is a whole artifact. Use `npm run build:sourcemap` if
you want the `.map` files alongside them for debugging — but don't ship the bundle
without its map then. The bundle is CommonJS (`--format=cjs`) even though the
package is `"type": "module"`; esbuild's `--format=cjs` governs the output, so
the shebang `node` invocation loads it correctly regardless of the package
type.

### Seeding into an ai-sandbox

Because the artifact is one file with no symlinks and no install step, seeding
it into an ai-sandbox golden is a single `copy`:

```bash
sandbox golden entry add copy \
  <repo>/dist/server.cjs .local/bin/rosql-mcp
```

`node` is in the sandbox image and `~/.local/bin` is on `PATH`, so the copied
file is directly runnable. Register it as described in
[Register with an MCP client](#register-with-an-mcp-client).

## Alternative: install via npm

These work, but they give up the property above — npm creates a package
directory and a symlink instead of leaving you one standalone file. Prefer the
self-contained executable unless you specifically want npm to manage the
install.

System-wide (requires sudo), puts `rosql-mcp` on the system `PATH` for
all users:

```bash
npm install
npm run build
npm install -g .
```

User-local (no sudo) — installs the package under
`~/.local/lib/node_modules/rosql/` and drops a symlink at
`~/.local/bin/rosql-mcp`:

```bash
npm install
npm run build
npm install -g --prefix=$HOME/.local .
```

To upgrade, re-run the build + install commands in place (`git pull && npm
install && npm run build && npm install -g --prefix=$HOME/.local .`) — npm
overwrites the symlink and package directory. To uninstall:
`npm rm -g --prefix=$HOME/.local rosql`.

## Configuration

Profiles are read from the file named by `ROSQL_CONFIG`, otherwise from `./.rosql/config.ini` when that file exists, otherwise from `~/.rosql/config.ini`. A missing file is an error. `[common]` holds `default_profile` and shared limits. Every other section is a profile, and the section name is the profile name. Login settings, including host, user, password, and TLS, belong on the profile. A profile replaces only the shared keys it sets. `rosql help config` prints the layout and every parameter.

```ini
[common]
default_profile = local
max_rows = 1000
query_timeout_ms = 30000

[local]
title = Local MySQL
description = Read-only account on this machine
dialect = mysql
host = localhost
user = mcp_user
password_env = MYSQL_PASSWORD
# password_base64 = c2VjcmV0
# password_encrypted = v1:...   # from: rosql encrypt-password <<<"secret"

[pg1]
title = App Postgres
dialect = postgres
host = db.internal
database = app
user = mcp_user
password_env = PG1_PASSWORD
max_rows = 100
```

## Environment

`password_env` names an environment variable that holds a password. That variable is read from the process environment, then from `.env` in the same directory as the config file. Set `ROSQL_ENV` to use a different dotenv file.

```bash
export ROSQL_ENV=/path/to/custom.env
```

## Encrypted password

`password_encrypted` stores a `v1:` token on the profile. The key stays in the environment.

Create a 32-byte key. The command does not create one when `ROSQL_KEY` is missing:

```bash
export ROSQL_KEY="$(openssl rand -base64 32)"
```

Print a token. `printf` does not add a newline. `echo` does, and that newline becomes part of the password:

```bash
printf '%s' 'strong_password' | rosql encrypt-password
```

Put the printed line on the profile and remove any other password source:

```ini
password_encrypted = v1:...
```

Keep that key permanently. The `v1:` token cannot be decrypted without the same key, and the password cannot be recovered from the token. Store `ROSQL_KEY` where it is present whenever `rosql` or `rosql-mcp` starts:

- The process environment, such as the MCP client's server settings.
- `.env` in the same directory as the config file (`./.rosql/.env` or `~/.rosql/.env`).
- The file named by `ROSQL_ENV`.

Do not put the key in `config.ini`. A `ROSQL_KEY` already set in the process is kept; the `.env` file does not replace it. To use another variable, run `rosql encrypt-password --key-env NAME`, set `password_key_env = NAME` on the profile, and store `NAME` in one of the same places. `rosql encrypt-password --help` prints these steps.

> [!NOTE]
> The `EXPLAIN` preflight checks are heuristic safeguards designed to block heavy scans or accidental denial of service (DoS). Since summing estimated rows and checking for full-table scans can both over- and under-estimate execution costs, these limits are treated as best-effort defense-in-depth measures. Scoping your MySQL user privileges is the primary line of defense.

## Deployment: use a read-only MySQL account

**A read-only account is required to use the `run_query` tool safely.** The server executes queries with whatever privileges the configured credentials hold. Create a dedicated account scoped strictly to `SELECT` and `SHOW VIEW` (no DML, no DDL, no administrative privileges):

```sql
CREATE USER 'mcp_user'@'%' IDENTIFIED BY 'strong_password';
GRANT SELECT, SHOW VIEW ON *.* TO 'mcp_user'@'%';
FLUSH PRIVILEGES;
```

Put that user on the profile, with `password_env` naming the variable that holds the password. This limits blast radius if credentials are ever leaked.

## Register with an MCP client

`rosql-mcp` is a stdio MCP server. It takes no arguments and needs no environment variables: profiles come from the config file. Register it in your MCP client as a local (stdio) server whose command is `rosql-mcp`, or `node /path/to/dist/server.cjs` when it is not on `PATH`. Name the server `rosql`. Each client documents its own config file format.

## Install the agent skill

`rosql print-skill` prints a skill file (`SKILL.md`) that teaches an AI agent to use the `rosql` commands and the MCP tools. Save it where your agent loads skills, and run it again after upgrading:

```bash
mkdir -p <skills-dir>/rosql
rosql print-skill > <skills-dir>/rosql/SKILL.md
```

The source is `skills/rosql/SKILL.md` in this repository.

## Tools and commands

Words used everywhere: a **profile** is a configured database login, a **schema** is a MySQL database or a Postgres schema, and a **table** is always written `schema.table`.

Each MCP tool has a `rosql` command with the same name, `-` for `_`, that prints the tool's JSON result:

| MCP tool | CLI | Returns |
|---|---|---|
| `list_profiles` | `rosql list-profiles` | `[{ name, title, description, dialect, host, default }]`. No password, user, port, or database. |
| `list_schemas` | `rosql list-schemas` | `[{ name }]`, without system schemas |
| `list_tables` | `rosql list-tables <schema>` | `[{ name, type }]`, type `table`, `view`, `materialized_view`, or `foreign_table` |
| `describe_table` | `rosql describe-table <schema.table>` | `{ schema, table, columns, primary_key, indexes, foreign_keys }` |
| `run_query` | `rosql run-query [sql]` | `{ rows, meta }` for one read-only SELECT |

Every tool except `list_profiles` takes an optional `profile` argument; the CLI flag is `--profile <name>` or `-p <name>`. Omit it to use `default_profile`. A tool rejects an argument it does not list.

`run_query` EXPLAINs the query first. With the default `explain_mode = reject`, a full table scan or a plan estimated above `max_explain_rows` is rejected; filter on the primary key or an index from `describe_table`. `meta.truncated` says whether `max_rows` or `max_result_bytes` cut the result.

```bash
rosql list-profiles
rosql list-schemas -p pg1
rosql list-tables app
rosql describe-table app.users
rosql run-query 'SELECT id FROM app.users WHERE id = 1'
rosql run-query --profile pg1 <<'SQL'
SELECT id, email FROM app.users WHERE email = 'ada@example.com'
SQL
```

`run-query` reads the SQL from stdin when it has no SQL argument or the argument is `-`. Exit 0 prints the result on stdout. Exit 1 is a tool or parameter error on stderr. Exit 2 is a bad command line. `rosql help` lists the commands, `rosql <command> --help` describes one, and `rosql-mcp --help` explains the server.

## Development

```bash
npm run dev     # run with tsx (hot reload)
npm run build   # bundle with esbuild -> self-contained dist/server.cjs
npm run lint    # type-check with tsc
npm test                 # unit tests; does not start databases
npm run test:integration # MySQL 8.4 and Postgres 16 in Docker, then the tools and the CLI
npm run release-check    # version, changelog, lint, unit tests, and build
```

## Release

A release is an annotated `v*` tag. Pushing that tag runs `.github/workflows/release.yml`, which publishes `rosql-mcp` and `rosql`. Pushing the branch leaves the release unpublished. GitHub fills the release notes from the commits. The curated list stays in `CHANGELOG.md`.

Prepare the commit you will tag:

1. Set `src/version.ts` and `package.json` `"version"` to the same value.
2. In `CHANGELOG.md`, give that version a dated section, `## [3.0.1] - 2026-12-13`. The check needs that exact heading with a `YYYY-MM-DD` date, and at least one `- ` entry before the next `## ` heading. `## [3.0.1] - Unreleased`, a section with no entries, a longer heading such as `## [3.0.10]`, or the version written only in a sentence, does not count. Point the version link at the bottom at the compare from the previous tag to this one, `v3.0.0...v3.0.1`.
3. Run `npm run release-check`. It checks the version and the changelog, then lint, unit tests, and the build. `npm run release-check -- v3.0.1` names the tag. The command does not publish.
4. Commit those changes and push the branch.

Tag that commit. `v3.0.0` used this form:

```bash
git push origin release-3.0.x
git tag -a v3.0.1 -m "release 3.0.1"
git push origin v3.0.1
```

The workflow stops before `npm ci` when the tag differs from `src/version.ts` and `package.json`, or when `CHANGELOG.md` has no dated `## [version] - YYYY-MM-DD` section with entries for it.

## Upgrading to 3.1

3.1 renames the tools, commands, arguments, and limit keys so that they all use one vocabulary. Old names fail with an error; none is accepted as an alias.

| 3.0 | 3.1 |
|---|---|
| tool `show_databases`, command `show-databases` | `list_schemas`, `list-schemas` |
| tool `show_tables` (`database`), command `show-tables` | `list_tables` (`schema`), `list-tables` |
| tool `show_create_table`, command `show-create-table` | `describe_table`, `describe-table`, which returns JSON instead of `CREATE TABLE` text |
| tool `run_select_query`, command `query` | `run_query`, `run-query` |
| command `profiles` | `list-profiles`, which prints JSON |
| argument `connection`, flag `--connection` / `-c` | `profile`, `--profile` / `-p` |
| key `connection_limit` | `max_connections` |
| key `timeout_ms` | `query_timeout_ms` |
| key `max_bytes` | `max_result_bytes` |
| key `max_length` | `max_sql_length` |

Also changed:

- A MySQL table must be written `schema.table` in `describe_table`, as it already had to be in queries.
- `list_schemas` and `list_tables` return the same JSON shape on MySQL and Postgres.
- `rosql help` no longer prints the config reference; `rosql help config` does.
- `~/.mysql-mcp-server` and `~/.mysql-schema-mcp-server` are no longer read. Move the file to `~/.rosql/config.ini`.
- Update MCP client permission rules that name the old tools, such as `mcp__rosql__show_tables`.

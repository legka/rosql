# MySQL MCP Server

A Model Context Protocol server that provides MySQL database schema inspection tools via stdio transport.

Requires Node.js 18+ (that is the only runtime requirement).

## Build the self-contained executable

**This is the point of the project: you end up with self-contained executables
on your `PATH`, and nothing else.** Every runtime dependency
(`@modelcontextprotocol/sdk`, `mysql2`, `pg`, `node-sql-parser`, `dotenv`)
is bundled into each file, each carries a `#!/usr/bin/env node` shebang, and
each is marked executable. They run under a bare `node` with **no `node_modules`
present**. `mysql-mcp-server` is the stdio MCP server. `mysql-mcp-cli` is the
terminal command.

```bash
mysql-mcp-server   # starts the stdio MCP server
mysql-mcp-cli help
```

### The one command

```bash
git clone https://github.com/legka/mysql-mcp-server.git ~/mysql-mcp-server
cd ~/mysql-mcp-server
scripts/install.sh          # or: npm run install:bin
```

That script does the whole job: installs the build dependencies, bundles the
sources, installs `~/.local/bin/mysql-mcp-server` and `~/.local/bin/mysql-mcp-cli`,
then **deletes `node_modules`** — because neither file needs it at runtime.

Options:

```bash
scripts/install.sh --bin-dir ~/bin     # install somewhere else (or BIN_DIR=...)
scripts/install.sh --keep-node-modules # keep deps around for development
scripts/install.sh --no-build          # just install already-built dist/server.cjs and dist/cli.cjs
```

Re-run the script to upgrade. To uninstall, delete both files
(`rm ~/.local/bin/mysql-mcp-server ~/.local/bin/mysql-mcp-cli`).

### Building it by hand

`npm run build` writes the bundle to `dist/server.cjs`; that file *is* the
executable — it just gets its final name when you put it on your `PATH`:

```bash
npm install          # build-time only
npm run build        # bundles everything into dist/server.cjs
rm -rf node_modules  # optional: the bundle does not need it

cp dist/server.cjs ~/.local/bin/mysql-mcp-server   # installed name
mysql-mcp-server                                   # starts the stdio MCP server
```

Make sure the target directory is on your `PATH` (`~/.local/bin` is the XDG
default; add `export PATH="$HOME/.local/bin:$PATH"` to your shell rc if not):

```bash
echo "$PATH" | tr ':' '\n' | grep -q "$HOME/.local/bin" \
  || echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc
```

### Build details

The default build emits **only** `dist/server.cjs` (no source map) so the
single file is the whole artifact. Use `npm run build:sourcemap` if you want
`dist/server.cjs.map` alongside it for debugging — but don't ship the bundle
without its map then. The bundle is CommonJS (`--format=cjs`) even though the
package is `"type": "module"`; esbuild's `--format=cjs` governs the output, so
the shebang `node` invocation loads it correctly regardless of the package
type.

### Seeding into an ai-sandbox

Because the artifact is one file with no symlinks and no install step, seeding
it into an ai-sandbox golden is a single `copy`:

```bash
sandbox golden entry add copy \
  <repo>/dist/server.cjs .local/bin/mysql-mcp-server
```

`node` is in the sandbox image and `~/.local/bin` is on `PATH`, so the copied
file is directly runnable. Register it as a stdio MCP server in
`~/.copilot/mcp-config.json`:

```json
{
  "mcpServers": {
    "mysql": {
      "type": "local",
      "command": "mysql-mcp-server"
    }
  }
}
```

## Alternative: install via npm

These work, but they give up the property above — npm creates a package
directory and a symlink instead of leaving you one standalone file. Prefer the
self-contained executable unless you specifically want npm to manage the
install.

System-wide (requires sudo), puts `mysql-mcp-server` on the system `PATH` for
all users:

```bash
npm install
npm run build
npm install -g .
```

User-local (no sudo) — installs the package under
`~/.local/lib/node_modules/mysql-mcp-server/` and drops a symlink at
`~/.local/bin/mysql-mcp-server`:

```bash
npm install
npm run build
npm install -g --prefix=$HOME/.local .
```

To upgrade, re-run the build + install commands in place (`git pull && npm
install && npm run build && npm install -g --prefix=$HOME/.local .`) — npm
overwrites the symlink and package directory. To uninstall:
`npm rm -g --prefix=$HOME/.local mysql-mcp-server`.

## Configuration

Profiles live in `~/.mysql-mcp-server/config.ini`. `[common]` holds defaults. Every other section is a profile: its name is the connection id, and `title` and `description` are display text. A profile replaces only the keys it sets. `mysql-mcp-cli help` prints the layout and every parameter.

```ini
[common]
default_profile = local
max_rows = 1000

[local]
title = Local MySQL
description = Read-only account on this machine
dialect = mysql
host = localhost
user = mcp_user
password_env = MYSQL_PASSWORD

[pg1]
title = App Postgres
dialect = postgres
host = db.internal
database = app
user = mcp_user
password_env = PG1_PASSWORD
max_rows = 100
```

Set `MYSQL_CONFIG` to point at a different file. When no file is present, the `MYSQL_*` variables below are the fallback.

## Environment fallback

Settings are loaded with the following priority (highest first):

1. Environment variables already set in the process
2. `./.env` — project-local overrides
3. `~/.mysql-mcp-server/.env` — global defaults

You can also point to a custom env file via `MYSQL_ENV`:

```bash
export MYSQL_ENV=/path/to/custom.env
```

### Example `.env` file

```ini
# ~/.mysql-mcp-server/.env
MYSQL_HOST=localhost
MYSQL_USER=mcp_user
MYSQL_PASSWORD=strong_password
# MYSQL_SSL=true
# MYSQL_SSL_CA=/etc/ssl/mysql-ca.pem
# MYSQL_SSL_REJECT_UNAUTHORIZED=true
# MYSQL_CONNECTION_LIMIT=3
# MYSQL_IDLE_TIMEOUT_MS=300000

# Extra profiles. The unprefixed variables above are the "default" profile.
# MYSQL_CONNECTIONS=db1,db2
# MYSQL_DB1_HOST=db1.internal
# MYSQL_DB1_USER=mcp_user
# MYSQL_DB1_PASSWORD=strong_password
# MYSQL_DB2_HOST=db2.internal
# MYSQL_DB2_USER=mcp_user
# MYSQL_DB2_PASSWORD=strong_password

# A Postgres profile. Port defaults to 5432 and the database name to postgres.
# MYSQL_CONNECTIONS=pg1
# MYSQL_PG1_DIALECT=postgres
# MYSQL_PG1_HOST=localhost
# MYSQL_PG1_DATABASE=app
# MYSQL_PG1_USER=mcp_user
# MYSQL_PG1_PASSWORD=strong_password
```

> **Security note:** Prefer the global `.env` file or environment variables over hardcoding passwords in your opencode config.

### Supported variables

| Variable | Default | Description |
|---|---|---|
| `MYSQL_DIALECT` | `mysql` | `mysql` or `postgres` (`postgresql` is accepted as an alias). A named profile uses `MYSQL_<NAME>_DIALECT` |
| `MYSQL_DATABASE` | `postgres` on Postgres profiles | Database name for a Postgres profile. A named profile uses `MYSQL_<NAME>_DATABASE`. MySQL profiles ignore it |
| `MYSQL_CONNECTIONS` | — | Comma-separated extra profile names (`db1,db2`). The name `default` is reserved for the unprefixed variables. A name `db1` reads `MYSQL_DB1_HOST`, `MYSQL_DB1_PORT`, `MYSQL_DB1_USER`, `MYSQL_DB1_PASSWORD`, `MYSQL_DB1_DATABASE`, `MYSQL_DB1_DIALECT`, `MYSQL_DB1_SSL`, `MYSQL_DB1_SSL_CA`, `MYSQL_DB1_SSL_REJECT_UNAUTHORIZED`, `MYSQL_DB1_CONNECTION_LIMIT`, and `MYSQL_DB1_IDLE_TIMEOUT_MS`, with the same defaults as the unprefixed variables |
| `MYSQL_HOST` | `localhost` | MySQL host for the `default` profile |
| `MYSQL_PORT` | `3306` | MySQL port |
| `MYSQL_USER` | — | MySQL user |
| `MYSQL_PASSWORD` | — | MySQL password |
| `MYSQL_SSL` | `false` | Enable TLS (`true` encrypts the wire; **without `MYSQL_SSL_CA` the server certificate is NOT verified**) |
| `MYSQL_SSL_CA` | — | Path to CA certificate file for server certificate verification |
| `MYSQL_SSL_REJECT_UNAUTHORIZED` | `true` | Set to `false` to allow unverified server certificates (insecure; explicit opt-in) |
| `MYSQL_CONNECTION_LIMIT` | `3` | Max connections in the pool (capped at 100) |
| `MYSQL_IDLE_TIMEOUT_MS` | `300000` (5 min) | Close idle pool after this duration (min 10s, max 24h) |
| `MYSQL_QUERY_MAX_ROWS` | `1000` | Maximum rows returned by `run_select_query` (capped at 100,000) |
| `MYSQL_QUERY_TIMEOUT_MS` | `30000` | Per-query timeout (ms) for `run_select_query` (capped at 300,000) |
| `MYSQL_QUERY_MAX_BYTES` | `1048576` (1 MiB) | Max JSON response size in bytes (capped at 10 MiB) |
| `MYSQL_QUERY_MAX_LENGTH` | `16384` | Max SQL string length in characters (capped at 1,048,576) |
| `MYSQL_QUERY_MAX_EXPLAIN_ROWS` | `1000000` | Reject query if estimated rows examined exceeds this (heuristic check; capped at 100,000,000) |
| `MYSQL_QUERY_MAX_OFFSET` | `100000` | Maximum allowed OFFSET to prevent expensive skip scans (capped at 1,000,000) |
| `MYSQL_QUERY_EXPLAIN_MODE` | `reject` | `reject` or `warn` for risky EXPLAIN plans (full table scans or high row estimates) |
| `MYSQL_ENV` | — | Path to a custom `.env` file |

> [!NOTE]
> The `EXPLAIN` preflight checks are heuristic safeguards designed to block heavy scans or accidental denial of service (DoS). Since summing estimated rows and checking for full-table scans can both over- and under-estimate execution costs, these limits are treated as best-effort defense-in-depth measures. Scoping your MySQL user privileges is the primary line of defense.

## Deployment: use a read-only MySQL account

**A read-only account is required to use the `run_select_query` tool safely.** The server executes queries with whatever privileges the configured credentials hold. Create a dedicated account scoped strictly to `SELECT` and `SHOW VIEW` (no DML, no DDL, no administrative privileges):

```sql
CREATE USER 'mcp_user'@'%' IDENTIFIED BY 'strong_password';
GRANT SELECT, SHOW VIEW ON *.* TO 'mcp_user'@'%';
FLUSH PRIVILEGES;
```

Configure the server with `MYSQL_USER=mcp_user` and `MYSQL_PASSWORD=strong_password`. This limits blast radius if credentials are ever leaked.

## Usage with opencode

Add to your opencode config:

```json
{
  "mcpServers": {
    "mysql": {
      "type": "local",
      "command": ["mysql-mcp-server"],
      "environment": {
        "MYSQL_HOST": "localhost",
        "MYSQL_USER": "mcp_user"
      }
    }
  }
}
```

Or point directly at the built file:

```json
{
  "mcpServers": {
    "mysql": {
      "type": "local",
      "command": ["node", "/path/to/mysql-mcp-server/dist/server.cjs"],
      "environment": {
        "MYSQL_HOST": "localhost",
        "MYSQL_USER": "mcp_user"
      }
    }
  }
}
```

## Tools

Every tool takes an optional `connection` argument. Omit it to use the `default` profile (the unprefixed `MYSQL_*` variables). Pass `"db1"` to use the profile declared in `MYSQL_CONNECTIONS`.

On a Postgres profile (`MYSQL_DIALECT=postgres`), `show_databases` lists schemas, `show_tables` treats `database` as a schema name, and `show_create_table` requires `schema.table`. `run_select_query` requires `schema.table` there too. MySQL profiles still use `database.table`. Query limits stay on the `MYSQL_QUERY_*` variables for both.

- **show_databases** — List all databases on the MySQL server
- **show_tables** — List all tables in a specific database (requires `database`)
- **show_create_table** — Show the CREATE TABLE statement for a specific table (requires `table`, supports `database.table` format)
- **run_select_query** — Run a read-only SELECT query. Single statement only; all tables must be `database.table` (requires `sql`)

## CLI

`mysql-mcp-cli` runs the same tools as the MCP server and then exits. `--connection` selects a profile. Leave it off to use `default`.

```bash
mysql-mcp-cli show-databases
mysql-mcp-cli show-databases --connection pg1
mysql-mcp-cli show-tables app
mysql-mcp-cli show-create-table app.users
mysql-mcp-cli query 'SELECT id FROM app.users LIMIT 10'
```

On a Postgres profile, `show-tables` takes a schema name and `query` requires `schema.table`. Exit 0 prints the tool result on stdout. Exit 1 is a tool or parameter error on stderr. Exit 2 is a bad command line.

## Development

```bash
npm run dev     # run with tsx (hot reload)
npm run build   # bundle with esbuild -> self-contained dist/server.cjs
npm run lint    # type-check with tsc
npm test                 # unit tests; does not start databases
npm run test:integration # MySQL 8.4 and Postgres 16 in Docker, then the tools and the CLI
```

## Upgrading from mysql-schema-mcp-server

Version `2.0.0` introduces breaking changes to the binary name and default configuration directory:

1. **Global Configuration File**: The default configuration directory has moved from `~/.mysql-schema-mcp-server/` to `~/.mysql-mcp-server/`.
   - *Fallback*: The server will automatically fall back to loading `~/.mysql-schema-mcp-server/.env` if `~/.mysql-mcp-server/.env` does not exist, emitting a warning to stderr.
   - *Migration*: It is recommended to move your configuration directory:
     ```bash
     mv ~/.mysql-schema-mcp-server ~/.mysql-mcp-server
     ```

2. **MCP Client Configuration**:
   - Update your client's MCP configuration settings. The CLI binary is now `mysql-mcp-server` (instead of `mysql-schema-mcp-server`).
   - If referencing `dist/server.cjs` directly, make sure to build the project (`npm run build`) and update the path to the new cloned directory.
   - You can also rename your MCP server key (e.g. from `"mysql-schema"` to `"mysql"` or `"mysql-mcp"`).


# MySQL Schema MCP Server

A Model Context Protocol server that provides MySQL database schema inspection tools via stdio transport.

Requires Node.js 18+.

## Install

```bash
npm install
npm run build
npm install -g .
```

This makes `mysql-schema-mcp-server` available globally on your PATH.

## Configuration

Settings are loaded with the following priority (highest first):

1. Environment variables already set in the process
2. `./.env` — project-local overrides
3. `~/.mysql-schema-mcp-server/.env` — global defaults

You can also point to a custom env file via `MYSQL_ENV`:

```bash
export MYSQL_ENV=/path/to/custom.env
```

### Example `.env` file

```ini
# ~/.mysql-schema-mcp-server/.env
MYSQL_HOST=localhost
MYSQL_USER=root
MYSQL_PASSWORD=your_password
# MYSQL_SSL=true
# MYSQL_SSL_CA=/etc/ssl/mysql-ca.pem
# MYSQL_SSL_REJECT_UNAUTHORIZED=true
# MYSQL_CONNECTION_LIMIT=3
# MYSQL_IDLE_TIMEOUT_MS=300000
```

> **Security note:** Prefer the global `.env` file or environment variables over hardcoding passwords in your opencode config.

### Supported variables

| Variable | Default | Description |
|---|---|---|
| `MYSQL_HOST` | `localhost` | MySQL host |
| `MYSQL_PORT` | `3306` | MySQL port |
| `MYSQL_USER` | — | MySQL user |
| `MYSQL_PASSWORD` | — | MySQL password |
| `MYSQL_SSL` | `false` | Enable TLS (`true` encrypts the wire; **without `MYSQL_SSL_CA` the server certificate is NOT verified**) |
| `MYSQL_SSL_CA` | — | Path to CA certificate file for server certificate verification |
| `MYSQL_SSL_REJECT_UNAUTHORIZED` | `true` | Set to `false` to allow unverified server certificates (insecure; explicit opt-in) |
| `MYSQL_CONNECTION_LIMIT` | `3` | Max connections in the pool (capped at 100) |
| `MYSQL_IDLE_TIMEOUT_MS` | `300000` (5 min) | Close idle pool after this duration (min 10s, max 24h) |
| `MYSQL_ENV` | — | Path to a custom `.env` file |

## Deployment: use a read-only MySQL account

The server only reads schema metadata, but it will execute queries with whatever privileges the configured credentials hold. Create a dedicated account scoped to `SELECT` and `SHOW VIEW`:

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
    "mysql-schema": {
      "type": "local",
      "command": ["mysql-schema-mcp-server"],
      "environment": {
        "MYSQL_HOST": "localhost",
        "MYSQL_USER": "root"
      }
    }
  }
}
```

Or point directly at the built file:

```json
{
  "mcpServers": {
    "mysql-schema": {
      "type": "local",
      "command": ["node", "/path/to/mysql-schema-mcp-server/dist/server.cjs"],
      "environment": {
        "MYSQL_HOST": "localhost",
        "MYSQL_USER": "root"
      }
    }
  }
}
```

## Tools

- **show_databases** — List all databases on the MySQL server
- **show_tables** — List all tables in a specific database (requires `database`)
- **show_create_table** — Show the CREATE TABLE statement for a specific table (requires `table`, supports `database.table` format)

## Development

```bash
npm run dev     # run with tsx (hot reload)
npm run build   # bundle with esbuild
npm run lint    # type-check with tsc
npm test        # run tests with vitest
```

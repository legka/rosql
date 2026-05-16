# MySQL Schema MCP Server

A Model Context Protocol server that provides MySQL database schema inspection tools via stdio transport.

## Configuration

Settings are loaded with the following priority (highest first):

1. Environment variables already set in the process
2. `./.env` — project-local overrides
3. `~/.mysql-schema-mcp-server/.env` — global defaults

Supported variables:

- `MYSQL_HOST` - MySQL host (default: `localhost`)
- `MYSQL_USER` - MySQL user (default: `root`)
- `MYSQL_PASSWORD` - MySQL password

## Usage with opencode

Add to your opencode config:

```json
{
  "mcpServers": {
    "mysql-schema": {
      "type": "local",
      "command": ["node", "/path/to/mysql-schema-mcp-server/dist/server.cjs"],
      "environment": {
        "MYSQL_HOST": "localhost",
        "MYSQL_USER": "root",
        "MYSQL_PASSWORD": "your_password"
      }
    }
  }
}
```

## Build

```bash
npm install
npm run build
```

The built binary will be at `dist/server.cjs`.

## Tools

- **show_databases** - List all databases on the MySQL server
- **show_tables** - List all tables in a specific database (requires `database`)
- **show_create_table** - Show the CREATE TABLE statement for a specific table (requires `table`, supports `database.table` format)

# Proposal

## Why

The binaries and the config directory are still named as a MySQL MCP server. The tool speaks MySQL and Postgres, and the terminal command is not an MCP server. The names are `rosql-mcp` for the stdio server and `rosql` for the CLI. The config directory becomes `~/.rosql`.

## What Changes

- **BREAKING** for client config and install paths: the MCP command is `rosql-mcp` and the CLI command is `rosql`.
- The MCP server identifies itself as `rosql-mcp`.
- The default config directory is `~/.rosql`. `config.ini` and `.env` are read there first.
- If `~/.rosql` has neither file, `~/.mysql-mcp-server` and then `~/.mysql-schema-mcp-server` are still read, with a warning that names `~/.rosql` as the place to move them.
- `MYSQL_CONFIG` and the `MYSQL_*` profile variables stay. Removing those is a later step.
- The GitHub repository URL is unchanged.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `cli`: the installed command name is `rosql`.
- `distribution`: the installed MCP command and the server name are `rosql-mcp`.
- `profile-config`: the default config file is `~/.rosql/config.ini`, with the old directories as deprecated fallbacks.
- `integration-tests`: the live CLI process is `rosql`.

## Impact

- `package.json` name and `bin`, install script, README, help text, server identity, config path resolution, and the tests that assert those names.
- No new dependency. No change to SQL behavior.

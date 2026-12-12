# Spec Delta

## MODIFIED Requirements

### Requirement: Profile file location
When `MYSQL_CONFIG` is set, the server SHALL read that file. Otherwise it SHALL read `~/.rosql/config.ini` when that file exists. When it does not, the server SHALL read `~/.mysql-mcp-server/config.ini` and then `~/.mysql-schema-mcp-server/config.ini`, and SHALL warn that the directory should move to `~/.rosql`. The file SHALL use `[section]` headers and `key = value` lines.

#### Scenario: Explicit path
- **WHEN** `MYSQL_CONFIG` points at a profile file
- **THEN** profiles are loaded from that file

#### Scenario: Deprecated directory
- **WHEN** `~/.rosql/config.ini` is absent and `~/.mysql-mcp-server/config.ini` exists
- **THEN** profiles are loaded from the old file and stderr warns to move the directory to `~/.rosql`

### Requirement: Fallback to environment variables
When `MYSQL_CONFIG` is unset and none of `~/.rosql/config.ini`, `~/.mysql-mcp-server/config.ini`, or `~/.mysql-schema-mcp-server/config.ini` exist, profiles SHALL still be loaded from the `MYSQL_*` variables.

#### Scenario: No config file
- **WHEN** no profile file is present and `MYSQL_HOST` is set
- **THEN** the default profile uses that host

### Requirement: Help lists the config
`rosql help` SHALL print a config section that shows the `[common]` and profile structure and every accepted parameter, including where the parameter may appear and its default.

#### Scenario: Help shows the structure and a parameter
- **WHEN** the user runs `rosql help`
- **THEN** stdout contains `[common]`, `title`, `max_rows`, and `~/.rosql`

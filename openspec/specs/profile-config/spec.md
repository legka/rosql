# profile-config

## Purpose

Lets operators describe every database profile in one file, with shared defaults, per-profile overrides, and a help page that lists the file layout and every parameter.

## Requirements

### Requirement: Profile file location
When `MYSQL_CONFIG` is set, the server SHALL read that file. Otherwise it SHALL read `~/.rosql/config.ini` when that file exists. When it does not, the server SHALL read `~/.mysql-mcp-server/config.ini` and then `~/.mysql-schema-mcp-server/config.ini`, and SHALL warn that the directory should move to `~/.rosql`. The file SHALL use `[section]` headers and `key = value` lines.

#### Scenario: Explicit path
- **WHEN** `MYSQL_CONFIG` points at a profile file
- **THEN** profiles are loaded from that file

#### Scenario: Deprecated directory
- **WHEN** `~/.rosql/config.ini` is absent and `~/.mysql-mcp-server/config.ini` exists
- **THEN** profiles are loaded from the old file and stderr warns to move the directory to `~/.rosql`

### Requirement: Common defaults and profiles
`[common]` SHALL be the only reserved section and SHALL supply defaults. Every other section SHALL be a profile whose id is the section name. A profile SHALL replace only the keys it sets. `title` and `description` SHALL be profile fields. `default_profile` SHALL name the profile used when a call omits `connection`.

#### Scenario: Shared limit overridden by one profile
- **WHEN** `[common]` sets `max_rows` to 1000 and `[pg1]` sets `max_rows` to 100
- **THEN** `pg1` uses 100 and a profile that omits `max_rows` uses 1000

#### Scenario: Title is not the id
- **WHEN** a section is named `pg1` and sets `title` to `App Postgres`
- **THEN** the connection id is `pg1` and the title is `App Postgres`

#### Scenario: Reserved name is not a profile
- **WHEN** the file has `[common]` and `[pg1]`
- **THEN** `common` is not a profile id
- **AND** a call with `connection` set to `common` fails

#### Scenario: Default profile
- **WHEN** `[common]` sets `default_profile` to `local` and a call omits `connection`
- **THEN** the call uses the `local` profile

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

### Requirement: Base64 password
`password_base64` SHALL be accepted in `[common]` and in a profile. Its value SHALL be standard base64, and the decoded bytes SHALL be a UTF-8 password. A profile SHALL set at most one of `password`, `password_env`, and `password_base64`. Invalid base64 or non-UTF-8 bytes SHALL fail configuration and SHALL NOT open a pool. `rosql help` SHALL list `password_base64`.

#### Scenario: Decoded password is used
- **WHEN** a profile sets `password_base64` to the base64 encoding of `secret`
- **THEN** the pool password is `secret`

#### Scenario: More than one password source
- **WHEN** a profile sets both `password` and `password_base64`
- **THEN** loading the file fails and no pool is opened

#### Scenario: Invalid base64
- **WHEN** `password_base64` is not valid base64
- **THEN** loading the file fails and no pool is opened

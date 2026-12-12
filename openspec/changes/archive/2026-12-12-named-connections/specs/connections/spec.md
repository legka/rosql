# Spec Delta

## Purpose

Lets one server process hold several MySQL profiles and choose which profile a tool call uses, while a call that names no profile keeps using today's single `MYSQL_*` setup.

## ADDED Requirements

### Requirement: Default profile
The server SHALL always provide a profile named `default`, read from the unprefixed `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_SSL`, `MYSQL_SSL_CA`, `MYSQL_SSL_REJECT_UNAUTHORIZED`, `MYSQL_CONNECTION_LIMIT`, and `MYSQL_IDLE_TIMEOUT_MS` variables, with the same defaults those variables have today.

#### Scenario: Unprefixed settings are the default profile
- **WHEN** `MYSQL_CONNECTIONS` is unset and a tool call omits `connection`
- **THEN** the server connects with the unprefixed `MYSQL_*` settings

### Requirement: Named profiles
`MYSQL_CONNECTIONS` SHALL be a comma-separated list of profile names. Each name SHALL match letters, digits, and underscores, SHALL start with a letter, and SHALL be matched case-insensitively. For a name `db1` the server SHALL read `MYSQL_DB1_` plus the same suffixes as the default profile. The name `default` SHALL NOT appear in the list. A repeated name, ignoring case, SHALL be rejected. An empty or unset `MYSQL_CONNECTIONS` SHALL mean no extra profiles.

#### Scenario: Two extra profiles
- **WHEN** `MYSQL_CONNECTIONS` is `db1, db2` and `MYSQL_DB1_HOST` and `MYSQL_DB2_HOST` are set
- **THEN** tool calls can select `db1` and `db2`, and each uses its own `MYSQL_DB1_*` or `MYSQL_DB2_*` settings

#### Scenario: Invalid list entry
- **WHEN** `MYSQL_CONNECTIONS` contains `default`, a duplicate, or a token that is not a profile name
- **THEN** a tool call fails with an error that quotes the bad entry and no pool is opened

### Requirement: Optional connection argument
Every tool SHALL accept an optional string argument `connection`. Omitting it SHALL select the `default` profile. A non-string value SHALL be rejected as an invalid parameter.

#### Scenario: Argument omitted
- **WHEN** a client calls `show_databases` without `connection`
- **THEN** the server uses the `default` profile

#### Scenario: Argument set
- **WHEN** a client calls `show_databases` with `connection` set to `db1`
- **THEN** the server uses the `db1` profile

### Requirement: Unknown profile name
A `connection` value that matches no configured profile SHALL be rejected as an invalid parameter. The error SHALL list the known profile names.

#### Scenario: Name not configured
- **WHEN** `connection` is `missing` and no profile has that name
- **THEN** the call fails as an invalid parameter and the message includes `default` and any names from `MYSQL_CONNECTIONS`

### Requirement: One pool per profile
Each profile SHALL have its own pool. Idle close SHALL apply to that profile's pool only.

#### Scenario: Two profiles open two pools
- **WHEN** one call uses `default` and another uses `db1`
- **THEN** the server creates two pools

#### Scenario: Idle close stays on one profile
- **WHEN** the `db1` pool is idle long enough to close and the `default` pool is not
- **THEN** only the `db1` pool is closed

### Requirement: Shutdown closes every pool
Shutdown SHALL close every pool that was opened and SHALL reject a later request for a pool.

#### Scenario: Both profiles were used
- **WHEN** the process shuts down after the `default` and `db1` pools have been created
- **THEN** both pools are closed
- **AND** a later request for either pool is rejected

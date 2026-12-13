# connections

## Purpose

Lets one server process hold several profiles from the config file and choose which profile a tool call uses.

## Requirements

### Requirement: Default profile
When a tool call omits `connection`, the server SHALL use the profile selected by `default_profile`, a section named `default`, or the only profile in the config file.

#### Scenario: Omitted connection
- **WHEN** a tool call omits `connection`
- **THEN** the server uses that default profile

### Requirement: Named profiles
Each profile section SHALL be selectable by its section name, compared case-insensitively. A repeated section name SHALL fail configuration.

#### Scenario: Two profiles
- **WHEN** the file has sections `db1` and `db2`
- **THEN** tool calls can select `db1` and `db2`, and each uses the settings in its own section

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
- **THEN** the call fails as an invalid parameter and the message includes the known profile names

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

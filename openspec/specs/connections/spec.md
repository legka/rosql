# connections

## Purpose

Lets one server process hold several profiles from the config file and choose which profile a tool call uses.

## Requirements

### Requirement: Named profiles
Each profile section SHALL be selectable by its section name, compared case-insensitively. A repeated section name SHALL fail configuration.

#### Scenario: Two profiles
- **WHEN** the file has sections `db1` and `db2`
- **THEN** tool calls can select `db1` and `db2`, and each uses the settings in its own section

### Requirement: Unknown profile name
A `profile` value that matches no configured profile SHALL be rejected as an invalid parameter. The error SHALL say `Unknown profile` and list the known profile names.

#### Scenario: Name not configured
- **WHEN** `profile` is `missing` and no profile has that name
- **THEN** the call fails as an invalid parameter and the message says `Unknown profile` and includes the known profile names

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

### Requirement: Profile list exposes no secrets
`list_profiles` SHALL NOT return a password or any value read through `password_env`, `password_base64`, or `password_encrypted`. It SHALL NOT return the user, port, database, or TLS settings.

#### Scenario: Password stays hidden
- **WHEN** a profile has a password set by any password field
- **THEN** the `list_profiles` result does not contain that password

#### Scenario: Connection details stay hidden
- **WHEN** a profile sets `user`, `port`, and `database`
- **THEN** the `list_profiles` result does not contain those keys

### Requirement: Profile list opens no pool
`list_profiles` SHALL NOT open a pool or contact a database. It SHALL read the same once-per-process configuration as the other tools.

#### Scenario: No pool opened
- **WHEN** a client calls `list_profiles` before any other tool
- **THEN** no pool exists afterwards

#### Scenario: Matches the selectable profiles
- **WHEN** the config file is edited after the first tool call and a client then calls `list_profiles`
- **THEN** the result lists the profiles from the first read, which are the ones a later call can select

### Requirement: Profile list config error
When the config file is missing or invalid, `list_profiles` SHALL fail as an invalid parameter with the same message the other tools give.

#### Scenario: No config file
- **WHEN** no config file is found and a client calls `list_profiles`
- **THEN** the call fails as an invalid parameter and the message says no config file was found

### Requirement: Optional profile argument
Every tool except `list_profiles` SHALL accept an optional string argument `profile`. Omitting it SHALL select the default profile. A non-string value SHALL be rejected as an invalid parameter. An argument named `connection` SHALL be rejected as an invalid parameter whose message says to use `profile`.

#### Scenario: Argument omitted
- **WHEN** a client calls `list_schemas` without `profile`
- **THEN** the server uses the default profile

#### Scenario: Argument set
- **WHEN** a client calls `list_schemas` with `profile` set to `db1`
- **THEN** the server uses the `db1` profile

#### Scenario: Old argument name
- **WHEN** a client calls `list_schemas` with `connection` set to `db1`
- **THEN** the call fails as an invalid parameter and the message says to use `profile`

### Requirement: Default profile selection
When a tool call omits `profile`, the server SHALL use the profile selected by `default_profile`, a section named `default`, or the only profile in the config file.

#### Scenario: Omitted profile
- **WHEN** a tool call omits `profile`
- **THEN** the server uses that default profile

### Requirement: List profiles tool
The server SHALL offer a `list_profiles` tool that takes no arguments. It SHALL return a JSON array with one object per configured profile, holding `name`, `title`, `description`, `dialect`, `host`, and `default`. `title` and `description` SHALL be `null` when the profile does not set them. `default` SHALL be `true` for exactly the profile used when a call omits `profile`.

#### Scenario: Two profiles listed
- **WHEN** the config file has profiles `default` (MySQL) and `pg1` (Postgres, with a title and description) and a client calls `list_profiles`
- **THEN** the result has two objects with each profile's name, title, description, dialect, and host
- **AND** only the `default` object has `default` set to `true`

#### Scenario: Unset title and description
- **WHEN** a profile sets neither `title` nor `description`
- **THEN** its object has `title` and `description` set to `null`

#### Scenario: Default chosen by default_profile
- **WHEN** `[common]` sets `default_profile = pg1`
- **THEN** only the `pg1` object has `default` set to `true`

#### Scenario: Argument given
- **WHEN** a client calls `list_profiles` with a `profile` argument
- **THEN** the call fails as an invalid parameter that names `profile`

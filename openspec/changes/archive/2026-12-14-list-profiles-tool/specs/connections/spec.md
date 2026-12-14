# Spec Delta

## ADDED Requirements

### Requirement: Profile list tool
The server SHALL offer a `list_profiles` tool that takes no arguments. It SHALL return a JSON array with one object per configured profile, holding `name`, `title`, `description`, `dialect`, `host`, and `default`. `title` and `description` SHALL be `null` when the profile does not set them. `default` SHALL be `true` for exactly the profile used when a call omits `connection`.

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

#### Scenario: Arguments are ignored
- **WHEN** a client calls `list_profiles` with a `connection` argument, of any type
- **THEN** the call succeeds and returns every profile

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

## MODIFIED Requirements

### Requirement: Optional connection argument
Every tool except `list_profiles` SHALL accept an optional string argument `connection`. Omitting it SHALL select the `default` profile. A non-string value SHALL be rejected as an invalid parameter.

#### Scenario: Argument omitted
- **WHEN** a client calls `show_databases` without `connection`
- **THEN** the server uses the `default` profile

#### Scenario: Argument set
- **WHEN** a client calls `show_databases` with `connection` set to `db1`
- **THEN** the server uses the `db1` profile

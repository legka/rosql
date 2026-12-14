# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Unknown profile name
A `profile` value that matches no configured profile SHALL be rejected as an invalid parameter. The error SHALL say `Unknown profile` and list the known profile names.

#### Scenario: Name not configured
- **WHEN** `profile` is `missing` and no profile has that name
- **THEN** the call fails as an invalid parameter and the message says `Unknown profile` and includes the known profile names

## REMOVED Requirements

### Requirement: Profile list tool
**Reason**: Restated for the `profile` argument and for rejecting unknown arguments.
**Migration**: See "List profiles tool".

### Requirement: Default profile
**Reason**: Restated for the `profile` argument.
**Migration**: See "Default profile selection".

### Requirement: Optional connection argument
**Reason**: The argument is renamed to `profile` so it matches `list_profiles`, `default_profile`, and the config file.
**Migration**: Pass `profile` instead of `connection`. See "Optional profile argument".

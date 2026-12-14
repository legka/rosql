# profile-config

## Purpose

Lets operators describe every database profile in one file, with shared defaults, per-profile overrides, and a help page that lists the file layout and every parameter.

## Requirements

### Requirement: Profile file location
When `ROSQL_CONFIG` is set, the server SHALL read that file. A set path that does not exist SHALL fail configuration. Otherwise the server SHALL read `./.rosql/config.ini` from the current directory when that file exists. Otherwise it SHALL read `~/.rosql/config.ini`. No other directory SHALL be searched. The file SHALL use `[section]` headers and `key = value` lines.

#### Scenario: Explicit path
- **WHEN** `ROSQL_CONFIG` points at a profile file
- **THEN** profiles are loaded from that file

#### Scenario: Missing explicit path
- **WHEN** `ROSQL_CONFIG` points at a file that does not exist
- **THEN** loading fails and no pool is opened

#### Scenario: Project directory
- **WHEN** the current directory has `.rosql/config.ini` and `~/.rosql/config.ini` also exists
- **THEN** profiles are loaded from the project file

#### Scenario: Retired name
- **WHEN** `MYSQL_CONFIG` points at a profile file and the current directory has `.rosql/config.ini`
- **THEN** profiles are loaded from the project file and nothing mentions `MYSQL_CONFIG`

#### Scenario: Deprecated directory
- **WHEN** `./.rosql/config.ini` and `~/.rosql/config.ini` are absent and `~/.mysql-mcp-server/config.ini` exists
- **THEN** loading fails because no config file was found

### Requirement: Common defaults and profiles
`[common]` SHALL be the only reserved section and SHALL supply defaults for shared settings. Every other section SHALL be a profile whose name is the section name. A profile SHALL replace only the shared keys it sets. `title`, `description`, `dialect`, `host`, `port`, `database`, `user`, `password`, `password_env`, `password_base64`, `password_encrypted`, `password_key_env`, `ssl`, `ssl_ca`, and `ssl_reject_unauthorized` SHALL be profile fields. Setting one of them in `[common]` SHALL fail configuration. `default_profile` SHALL name the profile used when a call omits `profile`.

#### Scenario: Shared limit overridden by one profile
- **WHEN** `[common]` sets `max_rows` to 1000 and `[pg1]` sets `max_rows` to 100
- **THEN** `pg1` uses 100 and a profile that omits `max_rows` uses 1000

#### Scenario: Title is not the id
- **WHEN** a section is named `pg1` and sets `title` to `App Postgres`
- **THEN** the profile name is `pg1` and the title is `App Postgres`

#### Scenario: Reserved name is not a profile
- **WHEN** the file has `[common]` and `[pg1]`
- **THEN** `common` is not a profile name
- **AND** a call with `profile` set to `common` fails

#### Scenario: Default profile
- **WHEN** `[common]` sets `default_profile` to `local` and a call omits `profile`
- **THEN** the call uses the `local` profile

#### Scenario: Connection setting is not shared
- **WHEN** `[common]` sets `host`
- **THEN** loading the file fails and no pool is opened

### Requirement: Config file is required
When `ROSQL_CONFIG` is unset and neither `./.rosql/config.ini` nor `~/.rosql/config.ini` exists, loading profiles SHALL fail with a message naming both paths and `ROSQL_CONFIG`, and SHALL NOT open a pool. Environment variables SHALL NOT describe a database. `password_env` MAY still name an environment variable that holds a password.

#### Scenario: No file
- **WHEN** no config file exists and `ROSQL_CONFIG` is unset
- **THEN** loading fails, the message names `./.rosql/config.ini`, `~/.rosql/config.ini`, and `ROSQL_CONFIG`, and no pool is opened

### Requirement: Dotenv file
When `ROSQL_ENV` is set, the server SHALL load that dotenv file. Otherwise it SHALL load `.env` in the directory of the resolved config file. A missing dotenv file SHALL NOT fail configuration. Variables from that file SHALL be available to `password_env`.

#### Scenario: Beside the config file
- **WHEN** the resolved config file is `/proj/.rosql/config.ini` and `/proj/.rosql/.env` sets `APP_PW`
- **THEN** a profile with `password_env = APP_PW` uses that value

#### Scenario: ROSQL_ENV overrides
- **WHEN** `ROSQL_ENV` points at another dotenv file
- **THEN** that file is loaded instead of `.env` beside the config file

#### Scenario: No config file
- **WHEN** no profile file is present
- **THEN** loading fails and no pool is opened

### Requirement: Help lists the config
`rosql help config` SHALL print the config reference: the search order, the `[common]` and profile structure with an example, and every accepted parameter with where it may appear and its default. It SHALL NOT read the config file.

#### Scenario: Help shows the structure and a parameter
- **WHEN** the user runs `rosql help config`
- **THEN** stdout contains `[common]`, `title`, `max_rows`, `query_timeout_ms`, and `~/.rosql`, and the exit code is 0

### Requirement: Base64 password
`password_base64` SHALL be accepted on a profile and SHALL NOT be accepted in `[common]`. Its value SHALL be standard base64, and the decoded bytes SHALL be a UTF-8 password. A profile SHALL set at most one of `password`, `password_env`, and `password_base64`. Invalid base64 or non-UTF-8 bytes SHALL fail configuration and SHALL NOT open a pool. `rosql help config` SHALL list `password_base64`.

#### Scenario: Decoded password is used
- **WHEN** a profile sets `password_base64` to the base64 encoding of `secret`
- **THEN** the pool password is `secret`

#### Scenario: More than one password source
- **WHEN** a profile sets both `password` and `password_base64`
- **THEN** loading the file fails and no pool is opened

#### Scenario: Invalid base64
- **WHEN** `password_base64` is not valid base64
- **THEN** loading the file fails and no pool is opened

### Requirement: Encrypted password
`password_encrypted` SHALL be accepted on a profile and SHALL NOT be accepted in `[common]`. The value SHALL be `v1:` followed by standard base64 of a 12-byte nonce, AES-256-GCM ciphertext, and a 16-byte tag. The key SHALL be 32 bytes of standard base64 from the environment variable named by `password_key_env`, or from `ROSQL_KEY` when `password_key_env` is omitted. A failed decryption SHALL fail configuration and SHALL NOT open a pool.

#### Scenario: Round trip
- **WHEN** a password is encrypted with a 32-byte key and stored as `password_encrypted`
- **THEN** loading the profile with that key yields the original password

#### Scenario: Wrong key
- **WHEN** `password_encrypted` is decrypted with a different 32-byte key
- **THEN** loading the file fails and no pool is opened

### Requirement: One password source
A profile SHALL set at most one of `password`, `password_env`, `password_base64`, and `password_encrypted`. `rosql help config` SHALL list `password_encrypted`.

#### Scenario: More than one password source
- **WHEN** a profile sets both `password` and `password_encrypted`
- **THEN** loading the file fails and no pool is opened

#### Scenario: Help lists the parameter
- **WHEN** the user runs `rosql help config`
- **THEN** stdout contains `password_encrypted`

### Requirement: Encrypt command
`rosql encrypt-password` SHALL read a password from stdin and write a `password_encrypted` value to stdout. It SHALL use `ROSQL_KEY` unless `--key-env` names another variable. It SHALL NOT open a database connection and SHALL NOT generate a key when `ROSQL_KEY` is missing. `rosql encrypt-password --help` SHALL explain how to create the 32-byte key, that the password is read without a trailing newline, that the printed token is stored as `password_encrypted`, and that the key must be kept permanently in the process environment, in `.env` beside the config file, or in the file named by `ROSQL_ENV`.

#### Scenario: Prints a token
- **WHEN** the user runs `rosql encrypt-password` with a password on stdin and a valid `ROSQL_KEY`
- **THEN** stdout is a `v1:` token and the exit code is 0

#### Scenario: Help explains the key and the token
- **WHEN** the user runs `rosql encrypt-password --help`
- **THEN** stdout contains `openssl rand -base64 32`, `password_encrypted`, `.env`, and `ROSQL_ENV`, and no pool is opened

### Requirement: Limit key names
Shared limit keys SHALL be named `max_*` for a cap and `*_timeout_ms` for a timeout: `max_connections`, `idle_timeout_ms`, `query_timeout_ms`, `max_rows`, `max_result_bytes`, `max_sql_length`, `max_offset`, and `max_explain_rows`, plus `explain_mode`. The keys `connection_limit`, `timeout_ms`, `max_bytes`, and `max_length` SHALL fail configuration with a message that names the key to use instead.

#### Scenario: Renamed key
- **WHEN** `[common]` sets `timeout_ms = 5000`
- **THEN** loading the file fails with a message that names `query_timeout_ms`, and no pool is opened

#### Scenario: New key
- **WHEN** a profile sets `max_sql_length = 2000`
- **THEN** that profile rejects a query longer than 2000 characters

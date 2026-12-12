# Spec Delta

## ADDED Requirements

### Requirement: Encrypted password
`password_encrypted` SHALL be accepted in `[common]` and in a profile. The value SHALL be `v1:` followed by standard base64 of a 12-byte nonce, AES-256-GCM ciphertext, and a 16-byte tag. The key SHALL be 32 bytes of standard base64 from the environment variable named by `password_key_env`, or from `ROSQL_KEY` when `password_key_env` is omitted. A failed decryption SHALL fail configuration and SHALL NOT open a pool.

#### Scenario: Round trip
- **WHEN** a password is encrypted with a 32-byte key and stored as `password_encrypted`
- **THEN** loading the profile with that key yields the original password

#### Scenario: Wrong key
- **WHEN** `password_encrypted` is decrypted with a different 32-byte key
- **THEN** loading the file fails and no pool is opened

### Requirement: One password source
A profile SHALL set at most one of `password`, `password_env`, `password_base64`, and `password_encrypted`. `rosql help` SHALL list `password_encrypted`.

#### Scenario: More than one password source
- **WHEN** a profile sets both `password` and `password_encrypted`
- **THEN** loading the file fails and no pool is opened

#### Scenario: Help lists the parameter
- **WHEN** the user runs `rosql help`
- **THEN** stdout contains `password_encrypted`

### Requirement: Encrypt command
`rosql encrypt-password` SHALL read a password from stdin and write a `password_encrypted` value to stdout. It SHALL use `ROSQL_KEY` unless `--key-env` names another variable. It SHALL NOT open a database connection.

#### Scenario: Prints a token
- **WHEN** the user runs `rosql encrypt-password` with a password on stdin and a valid `ROSQL_KEY`
- **THEN** stdout is a `v1:` token and the exit code is 0

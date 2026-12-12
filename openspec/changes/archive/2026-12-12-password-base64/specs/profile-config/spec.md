# Spec Delta

## ADDED Requirements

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

# Proposal

## Why

A profile password is either a literal `password` or the name of an environment variable. A literal is awkward when the secret contains characters that are easy to mangle in an ini file. `password_base64` carries the same secret as standard base64.

## What Changes

- Accept `password_base64` on `[common]` and on a profile. The decoded UTF-8 string is the password.
- A profile may set only one of `password`, `password_env`, and `password_base64`.
- Invalid base64, or bytes that are not UTF-8, is a config error and does not open a pool.
- `rosql help` lists the new parameter. `MYSQL_*` profiles are unchanged.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `profile-config`: a third password source, `password_base64`.

## Impact

- `src/profile-file.ts`, its tests, the help text, and a line in the README.
- No new dependency. Step 9, removing `MYSQL_*` profiles, stays later.

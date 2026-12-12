# Proposal

## Why

`password` and `password_base64` store a secret the file can be read back into. An encrypted password lets the file hold ciphertext while the key stays in the environment.

## What Changes

- Accept `password_encrypted` on `[common]` and on a profile. The value is `v1:` plus the base64 of a 12-byte nonce, AES-256-GCM ciphertext, and 16-byte tag.
- The key is 32 bytes of standard base64 in the environment variable named by `password_key_env`, or `ROSQL_KEY` when that key is omitted.
- A profile sets only one of `password`, `password_env`, `password_base64`, and `password_encrypted`. A profile password source replaces an inherited one.
- `rosql encrypt-password` reads the password from stdin and prints a `password_encrypted` value. It does not open a database.
- A bad key, a bad token, or a failed authentication tag fails configuration and does not open a pool.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `profile-config`: encrypted password source and the command that produces it.

## Impact

- `src/profile-file.ts`, `src/cli.ts`, a small crypto helper, tests, help text, README.
- Node `crypto` only. No new dependency.

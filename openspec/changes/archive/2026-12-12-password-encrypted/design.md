# Design

## Context

See proposal.md for why. Password sources are exclusive after `[common]` is overlaid on the profile. `CONFIG_FIELDS` is what `rosql help` prints.

## Goals / Non-Goals

**Goals:**

- AES-256-GCM with a random 12-byte nonce per encryption. The authentication tag is stored with the ciphertext.
- The key never lives in the profile file.

**Non-Goals:**

- No passphrase derivation. The operator supplies 32 raw key bytes as base64.
- No `MYSQL_*` equivalent. Encrypted passwords exist only in the profile file.

## Decisions

### Token

`v1:` plus base64 of `nonce || ciphertext || tag`. Decrypt checks the prefix, the decoded length, and `decipher.final()`. A tag failure, a short blob, or a bad key becomes `password_encrypted could not be decrypted` without echoing the token.

### Inheritance

If the profile itself sets any password source, inherited password sources are dropped before the exclusivity check. `password_key_env` still inherits. That lets `[common]` hold one key variable while one profile uses `password_env` instead of the shared ciphertext.

### Command

`encrypt-password` is handled before any pool is created. A single trailing newline on stdin is removed so a piped `echo` does not become part of the password. `--key-env` is rejected on the other commands.

## Risks / Trade-offs

- [Losing `ROSQL_KEY` makes every encrypted profile unreadable] → The error names the missing variable. The ciphertext stays in the file for when the key is restored.
- [Base64 of the key is still a secret in the environment] → That is the same place `password_env` already keeps secrets.

## Migration Plan

Run `rosql encrypt-password`, put the printed token in `password_encrypted`, and remove the other password key. Removing `password_encrypted` returns to the other forms.

## Open Questions

None.

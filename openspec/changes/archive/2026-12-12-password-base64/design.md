# Design

## Context

See proposal.md for why. `passwordFrom` accepts `password` or `password_env` and rejects both. `CONFIG_FIELDS` is the list `rosql help` prints, so a new key is documented by being added there.

## Goals / Non-Goals

**Goals:**

- Decode with a strict check. Node's base64 decoder ignores some bad input, so the value is accepted only when it matches the standard alphabet and round-trips.

**Non-Goals:**

- No base64url. No encryption. Base64 only keeps the ini file free of raw secret characters.
- `MYSQL_*` profiles do not gain a base64 variable.

## Decisions

### Alphabet

The value matches `^[A-Za-z0-9+/]+={0,2}$`. Length modulo 4 must not be 1. A padded value must have a length divisible by 4. The decoded buffer must round-trip to the same base64 text, and `TextDecoder` must accept it as UTF-8. The password is that string.

### Exclusivity

Zero or one of the three keys. The error names all three. An empty `password_base64` is an error.

## Risks / Trade-offs

- [Base64 is visible in the file and is not a secret store] → It is an encoding. `password_env` remains the way to keep the secret out of the file.

## Migration Plan

Add the key to a profile and remove `password` or `password_env` for that profile. Removing the key returns to the other forms.

## Open Questions

None.

# Tasks

## 1. Cipher and config

- [x] 1.1 Add AES-256-GCM `password_encrypted` with `password_key_env` / `ROSQL_KEY`, keep it exclusive with the other password sources, and verify tests cover a round trip, a wrong key, and a second source

## 2. CLI

- [x] 2.1 Add `rosql encrypt-password`, list the parameter in help, mention it in the README, and verify the command prints a `v1:` token without opening a pool

## Workflow follow-up

- Sync the profile-config delta into `openspec/specs/profile-config/spec.md` and archive `password-encrypted`.

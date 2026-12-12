# Tasks

## 1. Parser

- [x] 1.1 Parse the profile file (`common` defaults, per-profile overrides, `title`, `description`, `default_profile`, `password_env`) and verify tests cover an override, a reserved section, an unknown key, and both password forms

## 2. Runtime

- [x] 2.1 Load the file from `MYSQL_CONFIG` or `~/.mysql-mcp-server/config.ini`, fall back to `MYSQL_*` when it is absent, put resolved limits on the pool, and verify the existing env profile tests still pass

## 3. Help

- [x] 3.1 Print the file structure and every parameter from `mysql-mcp-cli help`, and verify the output contains `[common]`, `title`, and `max_rows`

## 4. Docs

- [x] 4.1 Document the file and the env fallback in the README and verify the section shows `[common]` and `default_profile`

## Workflow follow-up

- Sync the profile-config delta into `openspec/specs/profile-config/spec.md` and archive `profile-config`.
- Check off roadmap step 6.

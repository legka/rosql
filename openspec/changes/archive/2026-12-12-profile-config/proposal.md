# Proposal

## Why

Profiles are a flat list of `MYSQL_<NAME>_*` variables. That is hard to read once there are two databases, and the query limits cannot be shared and then overridden. The approved shape is one file: a reserved `common` section for defaults, one section per profile, `title` and `description` on each profile, and `mysql-mcp-cli help` printing the layout and every parameter.

## What Changes

- Read `~/.mysql-mcp-server/config.ini`, or the file named by `MYSQL_CONFIG`.
- `[common]` holds defaults, including the query limits and `default_profile`. Any other section is a profile. A profile replaces only the keys it sets.
- Each profile accepts `title` and `description`. The section name stays the connection id.
- `password_env` names an environment variable. A profile sets either `password` or `password_env`.
- When the file is absent, the existing `MYSQL_*` variables still define the profiles.
- `mysql-mcp-cli help` prints the file structure and every parameter with its default and where it may appear.
- `common` is the only reserved section name.

## Capabilities

### New Capabilities

- `profile-config`: the profile file, inheritance from `common`, and the help text that documents it.

### Modified Capabilities

- None. The env-variable profiles remain the fallback when no file is present.

## Impact

- `src/config.ts`, `src/pool.ts`, `src/tools.ts`, `src/cli.ts`, a new parser, README, tests.
- No new runtime dependency. The directory name stays `~/.mysql-mcp-server` until the rename step.

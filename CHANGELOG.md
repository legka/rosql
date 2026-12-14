# Changelog

Notable changes in the 3.0.x series. Releases before 3.0.0 are not listed.

## [Unreleased]

### Added

- The `list_profiles` MCP tool returns each profile's name, title, description, dialect, and host as JSON, and marks the default profile. It takes no arguments, opens no pool, and does not return a password, user, port, or database. The other tools' `connection` description points to it.

## [3.0.2] - 2026-12-14

### Changed

- A `v*` release also stops when the version's `CHANGELOG.md` section is not dated `YYYY-MM-DD` or has no entries.
- The release workflow runs on Node 22. vitest 5 does not support Node 20. `rosql-mcp` and `rosql` still run on Node 18 or later.

### Fixed

- The Postgres query check rejects functions that run SQL given as text, such as `query_to_xml`, `cursor_to_xml`, and `ts_stat`, and functions that dump a whole table, schema, or database, such as `table_to_xml` and `database_to_xml`. Before, a query run through them got past the check.
- The Postgres query check rejects `pg_try_advisory_lock_shared`, `pg_try_advisory_xact_lock`, and `pg_try_advisory_xact_lock_shared`, like the other advisory locks.
- A Postgres pool logs an idle connection's error on stderr. Before, a database restart or a killed backend ended `rosql-mcp` with an uncaught exception.
- On Postgres with `explain_mode = warn`, a failed EXPLAIN gives a warning and the query still runs. Before, the query failed because the transaction was aborted.
- `rosql` no longer cuts off long output written to a pipe.
- `rosql encrypt-password` reads stdin when a flag comes first, as in `rosql -v encrypt-password`.

## [3.0.1] - 2026-12-13

### Added

- `./.rosql/config.ini` is the project config. It replaces `~/.rosql/config.ini` instead of merging with it. `ROSQL_CONFIG` names a different file, and a missing path is an error.
- `.env` beside the resolved config file is loaded. `ROSQL_ENV` names a different dotenv file. A missing dotenv file is ignored.
- `rosql profiles` lists name, title, dialect, and host, marks the default profile, and does not print a password.
- `ROSQL_VERBOSE=1` (or `true`) and `rosql --verbose` / `-v` log the config file path, the profile in use, and pool open or close on stderr. Logging stays off unless asked, so MCP stdout stays clean.
- `npm run release-check` runs the version and changelog check, then lint, unit tests, and the build. `npm run release-check -- v3.0.1` checks that tag. It does not publish.
- The README explains how to publish a `v*` release.

### Changed

- A config file is required. `MYSQL_HOST`, `MYSQL_CONNECTIONS`, and `MYSQL_<NAME>_*` no longer describe a profile. `password_env` still names an environment variable.
- `MYSQL_CONFIG` and `MYSQL_ENV` are retired. When set, they are ignored after one warning.
- The config file is read once per process. A later edit does not affect an open pool.
- `ssl_reject_unauthorized` is profile-only, with `ssl` and `ssl_ca`. Setting it in `[common]` fails.
- `encrypt-password` help and the README say the key must be kept permanently: in the process environment, in `.env` beside the config file, or in the file named by `ROSQL_ENV`. The command does not create a key.
- A `v*` release stops when the tag does not match `src/version.ts` and `package.json`, or when `CHANGELOG.md` has no `## [version]` section for that version.

### Fixed

- Postgres `show_tables` and `show_create_table` pass the schema and table as bound parameters.

## [3.0.0] - 2026-12-13

### Added

- The package is `rosql`. The MCP server is `rosql-mcp` and the CLI is `rosql`. Config lives in `~/.rosql`. `~/.mysql-mcp-server` and `~/.mysql-schema-mcp-server` still load, with a warning to move them.
- Named profiles, selected with `connection`. A profile can set `dialect` to `mysql` or `postgres`.
- The `rosql` CLI runs `show-databases`, `show-tables`, `show-create-table`, `query`, `encrypt-password`, `version`, and `help`, then exits.
- Profiles load from `config.ini`. `[common]` holds `default_profile` and shared limits. Each other section is a profile.
- `password_base64` and `password_encrypted` (AES-256-GCM, a `v1:` token). The key is `ROSQL_KEY`, or the variable named by `password_key_env`.
- `rosql <command> --help`, `rosql help <command>`, and `rosql version` / `--version` / `-V`.
- A GitHub release attaches both self-contained binaries, `rosql-mcp` and `rosql`.

### Changed

- Connection settings belong on the profile: `title`, `description`, `dialect`, `host`, `port`, `database`, `user`, the password sources, `password_key_env`, `ssl`, and `ssl_ca`. Those keys are rejected in `[common]`.

[3.0.2]: https://github.com/legka/rosql/compare/v3.0.1...v3.0.2
[3.0.1]: https://github.com/legka/rosql/compare/v3.0.0...v3.0.1
[3.0.0]: https://github.com/legka/rosql/releases/tag/v3.0.0

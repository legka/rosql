# Roadmap

Each step is its own branch, stacked on the previous one. Steps 2–9 go through an OpenSpec cycle (propose, apply, archive). Step 1 does not.

- [x] **1. Update dependencies.** Runtime and dev packages are at current releases. `npm audit` is clean. Branch `chore/update-deps` (`586c140`).
- [x] **2. Named connections.** One process holds several MySQL profiles. Omit `connection` to use the `default` profile (`MYSQL_*`). Extra profiles use `MYSQL_CONNECTIONS` and `MYSQL_<NAME>_*`. Branch `feat/named-connections`. Spec: `openspec/specs/connections/spec.md`.
- [x] **3. Postgres.** A profile sets `MYSQL_DIALECT=postgres` (or `MYSQL_<NAME>_DIALECT`). Same `connection` argument. Catalog tools read `pg_catalog`. `run_select_query` requires `schema.table`, runs in `BEGIN READ ONLY`, and preflights with `EXPLAIN (FORMAT JSON)`. Branch `feat/postgres`. Spec: `openspec/specs/postgres/spec.md`.
- [x] **4. CLI.** `mysql-mcp-cli` is a second self-contained binary. Commands: `show-databases`, `show-tables`, `show-create-table`, `query`, `help`. `--connection` selects a profile. `mysql-mcp-server` stays stdio-only. Branch `feat/cli`. Spec: `openspec/specs/cli/spec.md`.
- [x] **5. Self-contained artifacts.** `dist/server.cjs` and `dist/cli.cjs` each copy to an empty directory and run with only Node. The copy test covers MCP `initialize`, CLI help, and a closed-port connect for MySQL and Postgres. Branch `feat/self-contained-artifacts`. Spec: `openspec/specs/distribution/spec.md`.
- [x] **6. Refactor configuration.** Profiles live in `config.ini`. `[common]` holds defaults, including query limits. Each other section is a profile with `title` and `description`, and it overrides only the keys it sets. `mysql-mcp-cli help` lists the layout and every parameter. `MYSQL_*` remains the fallback when the file is absent. Branch `feat/profile-config`. Spec: `openspec/specs/profile-config/spec.md`.
- [x] **7. Tests against real servers.** `npm run test:integration` starts MySQL 8.4 and Postgres 16 in Docker and runs the tools and the CLI against `app.users`. `npm test` stays mocked and does not start containers. Branch `feat/integration-docker`. Spec: `openspec/specs/integration-tests/spec.md`.
- [x] **8. Renaming.** The MCP binary is `rosql-mcp` and the CLI is `rosql`. The config directory is `~/.rosql`. `~/.mysql-mcp-server` and `~/.mysql-schema-mcp-server` still load, with a warning. The GitHub repository URL is unchanged. Branch `feat/rename-rosql`.
- [x] **9. Remove `MYSQL_*` profile support.** Profiles come only from the config file. `MYSQL_HOST`, `MYSQL_CONNECTIONS`, and `MYSQL_<NAME>_*` no longer describe a database. `password_env` may still name an environment variable for a secret. `ROSQL_CONFIG`, `MYSQL_CONFIG`, and `MYSQL_ENV` stay, because they point at files.
- [x] **10. Load dotenv beside the config file.** The default file is `.env` in the resolved config file's directory. `ROSQL_ENV` overrides that path. `MYSQL_CONFIG` and `MYSQL_ENV` are retired.
- [x] **11. Read the config once per process.** `getPool` and the idle timer share one parse. A later edit of the file does not affect an open pool.
- [x] **12. Isolate the integration CLI.** The CLI process in `npm run test:integration` receives `ROSQL_CONFIG` and `NODE_ENV=test`, so a repo `./.rosql/config.ini` cannot replace the Docker fixture.
- [x] **13. Check the release tag.** The release workflow fails when the `v*` tag does not match `src/version.ts` and `package.json`.
- [x] **14. Quote Postgres catalog names.** `show_tables` and `show_create_table` pass the schema and table as bound parameters.
- [x] **15. Keep TLS settings together.** `ssl_reject_unauthorized` is a profile field, with `ssl` and `ssl_ca`. Setting it in `[common]` fails configuration.
- [x] **16. Collapse the query-limit parsers.** The six numeric parsers in `src/config.ts` share one clamp with different defaults and caps.
- [x] **17. List profiles.** `rosql profiles` prints name, title, dialect, and host, marks the default profile, and does not print a password.
- [ ] **18. Document encrypt-password.** Explain how to create `ROSQL_KEY`, how to run `encrypt-password`, and where the token goes. Generating a key when `ROSQL_KEY` is missing is undecided.
- [ ] **19. Verbose logging.** A verbose mode writes operational detail to stderr: which config file was loaded, which profile a call used, and pool open or close. It stays off by default so MCP stdout stays clean.

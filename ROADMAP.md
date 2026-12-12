# Roadmap

Each step is its own branch, stacked on the previous one. Steps 2–9 go through an OpenSpec cycle (propose, apply, archive). Step 1 does not.

- [x] **1. Update dependencies.** Runtime and dev packages are at current releases. `npm audit` is clean. Branch `chore/update-deps` (`586c140`).
- [x] **2. Named connections.** One process holds several MySQL profiles. Omit `connection` to use the `default` profile (`MYSQL_*`). Extra profiles use `MYSQL_CONNECTIONS` and `MYSQL_<NAME>_*`. Branch `feat/named-connections`. Spec: `openspec/specs/connections/spec.md`.
- [x] **3. Postgres.** A profile sets `MYSQL_DIALECT=postgres` (or `MYSQL_<NAME>_DIALECT`). Same `connection` argument. Catalog tools read `pg_catalog`. `run_select_query` requires `schema.table`, runs in `BEGIN READ ONLY`, and preflights with `EXPLAIN (FORMAT JSON)`. Branch `feat/postgres`. Spec: `openspec/specs/postgres/spec.md`.
- [x] **4. CLI.** `mysql-mcp-cli` is a second self-contained binary. Commands: `show-databases`, `show-tables`, `show-create-table`, `query`, `help`. `--connection` selects a profile. `mysql-mcp-server` stays stdio-only. Branch `feat/cli`. Spec: `openspec/specs/cli/spec.md`.
- [x] **5. Self-contained artifacts.** `dist/server.cjs` and `dist/cli.cjs` each copy to an empty directory and run with only Node. The copy test covers MCP `initialize`, CLI help, and a closed-port connect for MySQL and Postgres. Branch `feat/self-contained-artifacts`. Spec: `openspec/specs/distribution/spec.md`.
- [x] **6. Refactor configuration.** Profiles live in `config.ini`. `[common]` holds defaults, including query limits. Each other section is a profile with `title` and `description`, and it overrides only the keys it sets. `mysql-mcp-cli help` lists the layout and every parameter. `MYSQL_*` remains the fallback when the file is absent. Branch `feat/profile-config`. Spec: `openspec/specs/profile-config/spec.md`.
- [ ] **7. Tests against real servers.** Run the tools and the CLI against MySQL and Postgres started in Docker. The current suite mocks the drivers.
- [ ] **8. Renaming.** The project, `mysql-mcp-server`, and `mysql-mcp-cli` are still named as a MySQL MCP server. It is no longer MySQL-only, and the CLI is not an MCP server. New names are not chosen yet.
- [ ] **9. Remove `MYSQL_*` support.** The environment-variable profile fallback goes away in a future release. Profiles come only from the config file. `password_env` may still name an environment variable for a secret.

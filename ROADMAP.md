# Roadmap

Each step is its own branch, stacked on the previous one. Steps 2–6 go through an OpenSpec cycle (propose, apply, archive). Step 1 does not.

- [x] **1. Update dependencies.** Runtime and dev packages are at current releases. `npm audit` is clean. Branch `chore/update-deps` (`586c140`).
- [x] **2. Named connections.** One process holds several MySQL profiles. Omit `connection` to use the `default` profile (`MYSQL_*`). Extra profiles use `MYSQL_CONNECTIONS` and `MYSQL_<NAME>_*`. Branch `feat/named-connections`. Spec: `openspec/specs/connections/spec.md`.
- [x] **3. Postgres.** A profile sets `MYSQL_DIALECT=postgres` (or `MYSQL_<NAME>_DIALECT`). Same `connection` argument. Catalog tools read `pg_catalog`. `run_select_query` requires `schema.table`, runs in `BEGIN READ ONLY`, and preflights with `EXPLAIN (FORMAT JSON)`. Branch `feat/postgres`. Spec: `openspec/specs/postgres/spec.md`.
- [ ] **4. CLI.** Subcommands on the same profiles, as a mode of this binary or as a second artifact. Launching with no arguments keeps the stdio MCP server.
- [ ] **5. Self-contained artifacts.** Each shipped file copies to another machine and runs. Node.js remains the only runtime requirement.
- [ ] **6. Refactor configuration.** Replace the `MYSQL_CONNECTIONS` / `MYSQL_<NAME>_*` layout. Profiles should not be expressed as prefixed env vars. The replacement shape is not chosen yet.

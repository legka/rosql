# Tasks

## 1. Conventions guard

- [ ] 1.1 Add `interface.test.ts` with the convention checks from `specs/interface-conventions`: tool names are exactly the five 3.1 names and `verb_noun`; every tool has a CLI command named with dashes; tool descriptions, server instructions, CLI help, and the skill contain no `connection`/`--connection` and every tool name where required. Mark the checks that need later groups with `it.todo` and turn each into a real test in the group that makes it pass. Verify `npx vitest run interface.test.ts` reports the todos and no failures.

## 2. Vocabulary and arguments in the tools

- [ ] 2.1 Rename the tools in `src/tools.ts` to `list_profiles`, `list_schemas`, `list_tables` (`schema`), `describe_table` (stub until group 3), and `run_query`, and the argument `connection` to `profile`. Rename validation messages to say schema, and `UnknownConnectionError`'s message to `Unknown profile`. Verify the renamed `server.test.ts` cases pass.
- [ ] 2.2 Set `additionalProperties: false` on every input schema and reject unknown arguments in `handleCallTool` before dispatch, with the `connection` → `profile` message. Verify with `server.test.ts` cases for `scheme`, `connection`, and `list_profiles` with `profile`.
- [ ] 2.3 Add a `summary` to each tool definition and rewrite the descriptions to state the dialect differences and, on `run_query`, the full-scan policy with a pointer to `describe_table`. Add the server `instructions` constant and pass it in `src/server.ts`. Turn the description and instructions todos in `interface.test.ts` into tests and verify they pass.

## 3. Catalog outputs

- [ ] 3.1 Make `list_schemas` return `[{ name }]` sorted, without system schemas, on both dialects. Verify with mocked `server.test.ts` cases for MySQL and Postgres.
- [ ] 3.2 Make `list_tables` return `[{ name, type }]` from `information_schema.tables` (MySQL) and `pg_class` (Postgres), and fail on an unknown schema. Verify with mocked cases for each type mapping and the unknown schema.
- [ ] 3.3 Implement `describe_table` per `specs/catalog-tools` (columns, primary key, indexes without the primary key's, foreign keys; unknown table error; `schema.table` required on both dialects) and delete `show_create_table`. Verify with mocked cases for each dialect, a view, and an expression index.
- [ ] 3.4 Extend the integration fixture with a view, a unique index, and an `orders` table with a foreign key to `users` on both servers, and check `list_schemas`, `list_tables`, and `describe_table` return identical shapes on both. Verify with `npm run test:integration`.

## 4. CLI

- [ ] 4.1 Build the tool commands in `src/cli.ts` from `TOOL_DEFINITIONS` (dashed name, required properties as positionals, help naming the tool) beside a table of CLI-only commands; replace `--connection`/`-c` with `--profile`/`-p` and make the old flag exit 2 with the hint. Turn the mirror todo in `interface.test.ts` into a test. Verify `cli.test.ts`, updated for the new names, passes.
- [ ] 4.2 Print the tool JSON for every tool command, including `list-profiles` (remove the text table and `formatProfiles`). Verify `rosql list-profiles` output parses as JSON and equals the tool result in `cli.test.ts`.
- [ ] 4.3 Read the SQL for `run-query` from stdin when no argument or `-` is given; empty stdin exits 2; `--help` reads nothing. Verify with `cli.test.ts` cases including a heredoc with `;` inside a string literal.
- [ ] 4.4 Split the help: grouped main help with summaries and the config pointer, `rosql help config` with the full reference, `help <command>` for every command. Verify with `cli.test.ts` and `profile-config` help cases (`max_rows` only in `help config`).
- [ ] 4.5 Handle `rosql-mcp --help`/`-h`, `--version`/`-V`, and other arguments (exit 2) in `src/server.ts` before connecting. Verify with a `distribution.test.ts` case on the built file and a unit case that no config is read.

## 5. Config

- [ ] 5.1 Rename the limit keys in `CONFIG_FIELDS` and the parsers (`max_connections`, `query_timeout_ms`, `max_result_bytes`, `max_sql_length`), and add the `RENAMED_KEYS` message for the old keys. Verify with `profile-file.test.ts` cases for each old key and one new key.
- [ ] 5.2 Remove the `~/.mysql-mcp-server` and `~/.mysql-schema-mcp-server` search, the deprecated-path warning, and `noteRetiredOverrides`; make the no-config message name both paths and `ROSQL_CONFIG`. Verify with the updated `profile-file.test.ts` location cases.

## 6. Skill

- [ ] 6.1 Move the skill to `skills/rosql/SKILL.md`, delete `.grok/skills/rosql/`, and rewrite it for the 3.1 names per `specs/agent-skill`. Turn the skill todos in `interface.test.ts` into tests and verify they pass.
- [ ] 6.2 Add `scripts/embed-skill.mjs`, the committed `src/skill-text.ts`, the build step, and `rosql print-skill`, with a test that fails when `src/skill-text.ts` differs from `SKILL.md`. Verify with `cli.test.ts` and a `distribution.test.ts` case that a copied `dist/cli.cjs` prints the skill with no config file.

## 7. Docs and release

- [ ] 7.1 Rewrite the README Tools and CLI sections for the 3.1 names and outputs, add "Install the agent skill", replace "Upgrading to rosql" with the 3.1 upgrade table, and update the config example to the new keys. Verify `grep -nE "show_|show-|run_select_query|--connection|timeout_ms|mysql-mcp" README.md` finds only the upgrade table.
- [ ] 7.2 Set version 3.1.0 in `package.json` and `src/version.ts`; write the `## [3.1.0]` changelog section leading with the rename table and folding in the unreleased `list_profiles` entry; add the roadmap item. Verify `npm run release-check -- v3.1.0` fails only on the missing date, as expected before release.

## 8. Final check

- [ ] 8.1 Verify `npm run release-check`, `npm run test:integration`, and `interface.test.ts` with no remaining todos all pass, and that `rosql help`, `rosql help config`, and `rosql-mcp --help` read as one product.

## Workflow follow-up

- Date the 3.1.0 changelog section when tagging, then archive with `/opsx:archive`.

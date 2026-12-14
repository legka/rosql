# Tasks

## 1. Profile summary

- [x] 1.1 Add `ProfileSummary` and a pure `summarizeProfiles(runtime: RuntimeConfig)` to `src/profile-file.ts` that copies only `name`, `title`, `description`, `dialect`, `host`, and `default`, with `null` for unset title and description. Verify with a `profile-file.test.ts` case that asserts the exact key set, `null` values, the default chosen by `default_profile`, and that a profile with `password`, `user`, `port`, and `database` set leaves none of them in the output.
- [x] 1.2 Build the `rosql profiles` table in `src/cli.ts` from `summarizeProfiles`. Verify the existing `rosql profiles` tests in `cli.test.ts` pass unchanged.

## 2. MCP tool

- [x] 2.1 Add `listProfiles()` to `src/pool.ts`, built from the cached `runtimeConfig()`. Verify with a `server.test.ts` case that it opens no pool and that it returns the first parse after the config file changes.
- [x] 2.2 Pull the `ConnectionConfigError` / `UnknownConnectionError` to `InvalidParams` mapping out of `poolFor` into a helper in `src/tools.ts`. Verify the existing `tool connection argument` tests pass.
- [x] 2.3 Add the `list_profiles` definition to `TOOL_DEFINITIONS` (no properties, description says `name` is the `connection` value and `default: true` marks the profile used when `connection` is omitted) and dispatch it in `handleCallTool` before `poolFor`. Verify with `server.test.ts` cases: the tool is in the tool list; the result is the JSON array for two profiles; no pool exists after the call; a non-string `connection` argument is ignored; a password is not in the result text; a missing config file fails as `InvalidParams` with the no-config-file message.
- [x] 2.4 Update the `connections` spec wording in code comments or tool descriptions that say every tool takes `connection`, if any. Verify with `grep -rn "connection" src/tools.ts` that the four query tools still describe `connection` and `list_profiles` does not.

## 3. Docs

- [x] 3.1 Add `list_profiles` to the README tool list and to the call table in `.grok/skills/rosql/SKILL.md`, beside `rosql profiles`. Verify both files name the tool and say it returns no password.
- [x] 3.2 Add an `## [Unreleased]` `### Added` entry for `list_profiles` to `CHANGELOG.md`, and a roadmap item for it in `ROADMAP.md`. Verify `npm run release-check` still passes (it checks only the tagged version's section).

## 4. Integration

- [x] 4.1 Call `list_profiles` in `integration.test.ts` against the Docker fixture and check that it lists the MySQL and Postgres profiles and marks the default. Verify with `npm run test:integration`.
- [x] 4.2 Verify the built server lists the tool: `npm run build`, then the self-contained copy test in `distribution.test.ts` passes, and `npm test` and `npm run lint` pass.

## Workflow follow-up

- Archive the change with `/opsx:archive` after review, which merges the delta into `openspec/specs/connections/spec.md`.

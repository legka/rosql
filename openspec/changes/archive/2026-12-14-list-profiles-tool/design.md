# Design

## Context

`src/pool.ts` parses the config file once per process (`runtimeConfig()`, cached in `runtimeCache`) and `getPool` selects a profile from that parse. `src/tools.ts` calls `poolFor(arguments)` before it dispatches on the tool name, so today every tool opens or reuses a pool and validates `connection`. `rosql profiles` in `src/cli.ts` calls `loadRuntimeConfig()` itself and formats a text table. Requirements are in `specs/connections/spec.md`.

## Goals / Non-Goals

**Goals:**
- One place decides which profile fields are public, used by both the MCP tool and the CLI.
- `list_profiles` sees exactly the profiles `getPool` can select.

**Non-Goals:**
- Changing `rosql profiles` output, or adding description to it.
- Deciding how a project config is trusted (roadmap item 21).
- Reporting whether a profile's pool is open or whether its server is reachable.

## Decisions

**Read the profiles through the pool module's cache.** Add `listProfiles(): ProfileSummary[]` to `src/pool.ts`, built from `runtimeConfig()`. Calling `loadRuntimeConfig()` from the tool instead would read the file again and could disagree with the pools after an edit, which breaks roadmap item 11 (read the config once per process). If `list_profiles` is the first call, it fills the cache, and later tools use the same parse.

**Public fields are an explicit allow-list.** `ProfileSummary` is `{ name, title, description, dialect, host, default }`, built field by field from `ConnectionProfile`. Spreading the profile and deleting the secrets would leak any field added later. `title` and `description` become `null` when unset, so every object has the same keys.

**Dispatch before `poolFor`.** `handleCallTool` checks for `list_profiles` before it calls `poolFor`. That keeps the tool from opening a pool and makes it ignore `connection`, including a non-string one. Rejecting `connection` was considered, but an agent that sends it out of habit would get an error for no benefit.

**Same error mapping as the other tools.** A `ConnectionConfigError` from the config read becomes `McpError(InvalidParams, message)`, as in `poolFor`. Pull that mapping into a small helper that both paths use.

**The CLI shares the summary, not the cache.** `rosql profiles` builds its table from the same summary function, applied to `loadRuntimeConfig()` output. The CLI runs one command per process, so the cache adds nothing there, and its output stays the same. To allow that, the summary is a pure function `summarizeProfiles(runtime: RuntimeConfig)` in `src/profile-file.ts`, and `listProfiles()` in `src/pool.ts` calls it with the cached config.

**Return shape.** A JSON array, pretty-printed like the other catalog tools. The description says the `name` values are what `connection` accepts and that `default: true` marks the profile used when `connection` is omitted.

## Risks / Trade-offs

- [The agent learns each profile's host] → Hosts are not secrets here, and the agent can already reach them through queries. Passwords, user, port, database, and TLS settings stay out by the allow-list, with a test that asserts the exact key set.
- [A project `./.rosql/config.ini` can supply misleading titles and descriptions] → Same trust problem as roadmap item 21, which this change does not widen: such a config can already steer every tool. The tool shows what is loaded.
- [Agents that already work around the gap by reading the unknown-connection error] → Unchanged; that error still lists the names.

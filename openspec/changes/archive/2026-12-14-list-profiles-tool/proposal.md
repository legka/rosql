# Proposal

## Why

Every MCP tool takes an optional `connection` argument, but nothing on the MCP side says which names are valid or what each profile is for. An agent has to guess a name, or call a tool with a wrong one and read the list from the error. The `title` and `description` fields were added to profiles so a caller can pick the right database, yet only `rosql profiles` shows the title and nothing shows the description to an agent.

## What Changes

- Add a `list_profiles` MCP tool. It returns each profile's name, title, description, dialect, and host, and marks the default profile.
- `list_profiles` takes no arguments. It does not open a pool and does not return a password, user, port, or database name.
- `list_profiles` reads the same once-per-process config as the other tools, so its answer matches the profiles a later call can select.
- A missing or invalid config file fails `list_profiles` as an invalid parameter, the same way it fails the other tools.
- `rosql profiles` builds its rows from the same profile summary as `list_profiles`. Its output does not change.
- The rule that every tool accepts `connection` now excludes `list_profiles`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `connections`: adds the profile list tool, and narrows "every tool accepts `connection`" to the tools that query a database.

## Impact

- `src/tools.ts`: new tool definition and handler, dispatched before `poolFor` so no pool is opened.
- `src/pool.ts`: exposes the cached runtime config's profile summaries.
- `src/cli.ts`: `rosql profiles` uses the shared summary.
- Tests: `server.test.ts` (tool list, output, no pool, no password, config error), `cli.test.ts` unchanged output, `integration.test.ts` against the Docker fixture.
- Docs: README tool list, `.grok/skills/rosql/SKILL.md` call table, `CHANGELOG.md`, `ROADMAP.md`.
- An agent can now see each profile's host. It still cannot see a password. Roadmap item 21 (untrusted project config) is unaffected: the tool shows what the loaded config already points at.

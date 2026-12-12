# Proposal

## Why

The distribution spec still describes one file, `dist/server.cjs`. The build now also emits `dist/cli.cjs`, and that bundle pulls in `pg` as well as `mysql2`. A copy of either file has to run on a machine whose only runtime is Node. Nothing in the suite currently copies the built files out of the repo and starts them.

## What Changes

- Require both `dist/server.cjs` and `dist/cli.cjs` to be self-contained executables.
- A copied server answers MCP `initialize`, and the first stdout line is JSON.
- A copied CLI prints help, and `show-databases` against a closed port reaches the driver (`mysql2` and `pg`) instead of failing with `MODULE_NOT_FOUND`.
- Add a test that builds the bundles, copies them to an empty directory, and runs those checks.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `distribution`: cover both shipped files, not only the MCP server bundle.

## Impact

- `openspec/specs/distribution/spec.md` and a new bundle test.
- No new runtime dependencies. The install script already copies both files.

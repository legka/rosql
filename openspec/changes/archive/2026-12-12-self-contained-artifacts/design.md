# Design

## Context

See proposal.md for why. `npm run build` already bundles `src/server.ts` and `src/cli.ts` with esbuild `--bundle` and no `--packages=external`. `pg` optionally references `pg-native` and `pg-cloudflare`. The Node path does not load either: native is behind `NODE_PG_FORCE_NATIVE` and a `MODULE_NOT_FOUND` catch, and `pg-cloudflare` is only required when the runtime reports itself as a Cloudflare worker.

## Goals / Non-Goals

**Goals:**

- One test copies the built files to a temp directory outside this repo and runs them with `process.execPath`'s directory on `PATH`.
- The test fails if stdout, stderr, or the exit status mentions `MODULE_NOT_FOUND` or `Cannot find module`.

**Non-Goals:**

- No Docker databases. That is a later roadmap step.
- No change to how esbuild is invoked unless the copy test shows a real missing module.
- The sandbox recipe stays a copy of the server file only. The CLI is a workstation command.

## Decisions

### What the copy test exercises

`distribution.test.ts` runs `npm run build` once, copies both bundles into `os.tmpdir()`, and uses a clean environment: `HOME` and `MYSQL_ENV` point at that temp directory, and the parent `node_modules` is not on the copied file's resolution path. Node resolves modules from the script location, so a file in `/tmp` does not see this repo.

The server check sends one `initialize` line and kills the process after the JSON response. The CLI checks are `help`, then `show-databases` to `127.0.0.1:1` as MySQL and as Postgres. A refused connection proves the driver constructed a socket. `NODE_PG_FORCE_NATIVE` is unset.

### Spec shape

The existing server requirement stays. The new requirement adds the CLI file and the copy checks, including the JSON-first stdout line that keeps the dotenv status text off the MCP stream.

## Risks / Trade-offs

- [The test builds the bundles, so it is slower than the unit tests] → esbuild finishes in well under a minute, and the hook timeout covers it.
- [A future pg release could require `pg-cloudflare` on Node] → The Postgres copy check fails in CI, and only then does an external exception get added.

## Migration Plan

No install change. `scripts/install.sh` already copies both files. Rollback is reverting the test and the spec delta.

## Open Questions

None.

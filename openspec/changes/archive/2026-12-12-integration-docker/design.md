# Design

## Context

See proposal.md for why. `npm test` is vitest over files named `*.test.ts`. `executeCli` shuts the pool down before it returns, so several CLI calls in one process cannot share a pool. `handleCallTool` does not shut down. `NODE_ENV=test` skips `~/.mysql-mcp-server/config.ini`.

## Goals / Non-Goals

**Goals:**

- One command starts both containers, waits until each accepts a connection, loads the fixture, runs the checks, and deletes the containers even when a check fails.
- Publish container ports on `127.0.0.1` with an ephemeral host port so a local MySQL or Postgres is left alone.

**Non-Goals:**

- No docker-compose file. `docker run` is enough.
- No TLS to the containers.
- The default unit suite does not gain a Docker requirement.

## Decisions

### How the suite is selected

`integration.test.ts` skips its body unless `RUN_INTEGRATION=1`. `npm test` loads the file and skips it. `npm run test:integration` sets that variable and runs the file. Vitest's default exclude is unchanged, so a developer who passes the filename without the variable still skips the Docker work.

### Servers

Images are `mysql:8.4` and `postgres:16`. Each container gets a name that includes the process id. The fixture is database or schema `app`, table `users`, row `(1, 'ada')`, and user `mcp` with password `mcp-pass` and `SELECT` only. Setup connects as the image's superuser. The checks connect as `mcp`.

The query is `SELECT name FROM app.users WHERE id = 1`, so the plan can use the primary key under the default `reject` explain mode.

### What calls the tools

`handleCallTool` runs the four tools for both profiles inside the test process. One extra child process runs `node_modules/.bin/tsx src/cli.ts query ...` with a clean `HOME`, so the CLI entry point and its env loading are exercised and its `shutdown()` cannot poison the in-process pools.

## Risks / Trade-offs

- [The first run pulls Postgres if the image is absent] → The integration command is opt-in. The hook timeout covers a cold start.
- [A primary-key lookup could still be planned as a sequential scan on a tiny table] → The assertion is the returned name. If explain rejects the plan, the test fails and the query or the fixture index gets adjusted.

## Migration Plan

No production change. `npm test` behaves as before. Removing the integration file and the npm script drops the Docker checks.

## Open Questions

None.

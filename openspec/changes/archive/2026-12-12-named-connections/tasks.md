# Tasks

## 1. Profile loader

- [x] 1.1 Add connection profile loading in `src/config.ts` (default profile, `MYSQL_CONNECTIONS`, per-name `MYSQL_<NAME>_*`, `dialect: "mysql"`) and verify tests cover a valid list, the reserved name `default`, a duplicate, and a bad token

## 2. Pools

- [x] 2.1 Give each profile its own pool, idle timer, and generation in `src/pool.ts`, keep no-argument `getPool` / `scheduleIdleClose` / `buildSslConfig` / `getPoolStatus` on `default`, and verify the existing pool tests plus a second-profile idle-close and shutdown test pass

## 3. Tools

- [x] 3.1 Add optional `connection` to every tool, map an unknown name and a bad `MYSQL_CONNECTIONS` to an invalid-parameter error that names the problem, and verify tool tests cover omitted, `db1`, unknown, and a non-string

## 4. Docs

- [x] 4.1 Document `MYSQL_CONNECTIONS` and the prefixed variables in the README and verify the new section names `db1` and the default profile

## Workflow follow-up

- Sync the connections delta into `openspec/specs/connections/spec.md` and archive `named-connections`.

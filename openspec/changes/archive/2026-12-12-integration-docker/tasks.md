# Tasks

## 1. Live checks

- [x] 1.1 Add `integration.test.ts` and `npm run test:integration` that start MySQL 8.4 and Postgres 16, load `app.users`, run the four tools as the read-only user, run one query through `mysql-mcp-cli`, and remove the containers, and verify `npm test` still skips that work while `npm run test:integration` passes

## 2. Docs

- [x] 2.1 Document `npm run test:integration` in the README and verify the section names Docker, MySQL, and Postgres

## Workflow follow-up

- Sync the integration-tests delta into `openspec/specs/integration-tests/spec.md` and archive `integration-docker`.
- Check off roadmap step 7.

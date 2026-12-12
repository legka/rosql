# Tasks

## 1. Env loader

- [x] 1.1 Move dotenv loading into `src/env.ts` with `quiet: true`, call it from the server `main()`, and verify the existing missing-env import test still passes

## 2. CLI

- [x] 2.1 Add `src/cli.ts` with the five commands, `--connection`, exit codes 0, 1, and 2, and a pool shutdown after each tool call, and verify `cli.test.ts` covers help, a missing argument, an unknown command, the default profile, a named profile, and a tool error

## 3. Bundle and install

- [x] 3.1 Bundle `dist/cli.cjs` from the build, map the `mysql-mcp-cli` bin, install both files from `scripts/install.sh`, and verify the built file starts with `#!/usr/bin/env node` and is executable

## 4. Docs

- [x] 4.1 Document `mysql-mcp-cli` in the README and verify the section shows `show-databases` and `--connection`

## Workflow follow-up

- Sync the cli delta into `openspec/specs/cli/spec.md` and archive `cli`.
- Check off roadmap step 4.

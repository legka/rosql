# Tasks: self-contained-build

## 1. Build

- [ ] 1.1 `package.json` `build`: remove `--packages=external` so esbuild
  bundles all runtime deps into `dist/server.cjs`; keep `--platform=node`,
  `--format=cjs`, the `#!/usr/bin/env node` banner, and the executable mode
- [ ] 1.2 Build and verify the artifact runs with **no** `node_modules`
  present: from a clean dir, `node dist/server.cjs` starts and responds to an
  MCP `initialize` over stdio without `MODULE_NOT_FOUND`
- [ ] 1.3 Exercise a real path (connect + a `SELECT`) against the bundle with
  no `node_modules` to flush out any `mysql2` dynamic-require gaps; if one
  surfaces, mark only that module `--external:` and document shipping it
  alongside (otherwise keep zero externals → single file)

## 2. Packaging hygiene

- [ ] 2.1 Add a `files: ["dist"]` field to `package.json` so a future
  `npm pack`/publish includes the built artifact despite `.gitignore`
  excluding `dist/` (not required for single-file seeding, but correct)

## 3. Docs

- [ ] 3.1 README: document the self-contained build and the ai-sandbox
  seeding recipe — single `copy` of `dist/server.cjs` to
  `.local/bin/mysql-mcp-server` plus the stdio entry in
  `~/.copilot/mcp-config.json`

## 4. Validate

- [ ] 4.1 `openspec validate self-contained-build --strict`

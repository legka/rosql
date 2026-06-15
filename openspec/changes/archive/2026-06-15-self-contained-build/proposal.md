# Proposal: self-contained-build

## Why

This server is meant to run as a stdio MCP server inside ai-sandbox
sandboxes, but it cannot currently be seeded into one cleanly. The build
(`esbuild ... --packages=external`) emits a ~28 KB stub that `require()`s
`@modelcontextprotocol/sdk`, `mysql2`, `node-sql-parser`, and `dotenv` from
`node_modules` at runtime. Getting those deps into a sandbox means a global
npm install, and `npm link`/`npm i -g` of this local package leaves
`~/.local/lib/node_modules/mysql-mcp-server` as a **symlink back to the host
repo**. ai-sandbox seeds config with `rsync -a`, which preserves that
symlink verbatim, so inside the sandbox it points at a host path that isn't
mounted — the link dangles and the MCP server fails to start.

All four runtime deps are pure JS (no native `.node` addons), so the build
can bundle them into a single self-contained file. Then seeding is a single
`copy` of one executable — no `node_modules`, no symlinks, no npm install.

## What Changes

- The build SHALL produce a **single self-contained** `dist/server.cjs`:
  all runtime dependencies bundled in, a `#!/usr/bin/env node` shebang, and
  no runtime `node_modules` requirement. (Today only the four direct deps
  are external; the goal is zero externals beyond Node built-ins.)
- If any dependency genuinely resists static bundling (e.g. a dynamic
  `require`), it SHALL be the documented minimal exception, kept external
  and shipped alongside — but the default and tested target is one file.
- Document seeding the artifact into an ai-sandbox golden as a single
  `copy` entry (`.local/bin/mysql-mcp-server`) plus the stdio entry in
  `~/.copilot/mcp-config.json`.

This is the first OpenSpec change in this repo; it also onboards OpenSpec
(the `openspec/` scaffold).

## Capabilities

### New Capabilities

- `distribution`: how the server is built and shipped — the self-contained
  single-file bundle contract and its runtime guarantees.

## Impact

- `package.json`: `build` script (drop `--packages=external`, or reduce to a
  documented minimal external set); optional `files` field for correct
  `npm pack` if ever published (today's `.gitignore` excludes `dist/`, which
  npm pack would otherwise honor and omit).
- New: `openspec/` scaffold; generated per-agent folders are gitignored.
- Verification (apply phase): the artifact loads and serves MCP stdio with
  **no** `node_modules` present.
- ai-sandbox: no code change there — seeding becomes a plain single-file
  `copy`. (Pairs with the ai-sandbox `copilot-config-seed` fix so
  `~/.copilot/mcp-config.json` rides into the golden.)

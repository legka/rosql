# Design: self-contained-build

## Current build

```
esbuild server.ts --bundle --platform=node --format=cjs \
  --packages=external --sourcemap \
  --banner:js="#!/usr/bin/env node" --outfile=dist/server.cjs
```

`--packages=external` tells esbuild to leave every bare import (`mysql2`,
`@modelcontextprotocol/sdk`, `node-sql-parser`, `dotenv`) as a runtime
`require()`. Output is a small stub that only runs where those packages are
installed in a resolvable `node_modules`.

## Target build

Drop `--packages=external` so esbuild inlines the dependency graph into one
file. The four direct deps are pure JS:

- `@modelcontextprotocol/sdk` — JS
- `mysql2` — JS (no required native addon; pure-JS protocol implementation)
- `node-sql-parser` — JS (imported via `node-sql-parser/build/mysql.js`)
- `dotenv` — JS

Keep `--platform=node` (so Node built-ins like `fs`, `os`, `net`, `crypto`
stay external — they're always present), `--format=cjs`, and the shebang
banner. Result: `dist/server.cjs` runs under a bare `node` with no
`node_modules`.

## Risk: dynamic requires

`mysql2` resolves some optional pieces via dynamic `require` (certain auth
plugins, charset/encoding tables). esbuild may emit a warning or leave a
dynamic require that throws only when that code path runs. Mitigation,
decided in the apply phase by actually running the bundle:

1. Bundle everything; run the server with **no** `node_modules` present and
   exercise connect + a `SELECT` to surface any missing-module error.
2. If a specific module fails to bundle, mark only that one `--external:` and
   ship it next to the binary (documented), keeping the artifact count
   minimal. The default success case is a single file.

`--packages=external` is therefore replaced by an explicit, possibly-empty
external allowlist rather than the blanket externalization.

## Seeding into ai-sandbox (single file)

With a self-contained artifact, the ai-sandbox recipe has no symlinks and no
npm:

```
sandbox golden entry add copy \
  ~/github/legka/mysql-mcp-server/dist/server.cjs .local/bin/mysql-mcp-server
```

The file already carries `#!/usr/bin/env node` and the mode bit; `node` is
in the sandbox image and `~/.local/bin` is on `PATH`. Register it for
copilot via `~/.copilot/mcp-config.json` (a stdio/local server with
`command: mysql-mcp-server`), which the ai-sandbox copilot plugin seeds into
the golden.

## Why not npm pack / tarball

`npm pack` would reintroduce a `node_modules` runtime requirement and, with
this repo's `.gitignore` excluding `dist/`, npm pack would omit the built
artifact unless a `files` field is added. The single-file bundle sidesteps
both. A `files: ["dist"]` field is still worth adding for correctness if the
package is ever published, but it is not on the seeding path.

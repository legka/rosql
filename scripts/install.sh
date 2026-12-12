#!/usr/bin/env bash
#
# install.sh — build the self-contained binaries and drop them on your PATH,
# leaving no node_modules behind.
#
# The build needs dev dependencies (esbuild + the runtime deps it bundles in)
# present momentarily. This script installs them, produces dist/server.cjs and
# dist/cli.cjs, copies those files to a bin dir on your PATH, and then removes
# node_modules so nothing lingers.
#
# Usage:
#   scripts/install.sh [--bin-dir DIR] [--keep-node-modules] [--no-build]
#
#   --bin-dir DIR        Where to install the executable (default: ~/.local/bin)
#   --keep-node-modules  Don't delete node_modules after building
#   --no-build           Skip the build; just install existing dist/server.cjs and dist/cli.cjs
#
# Env override: BIN_DIR=/some/dir scripts/install.sh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BIN_DIR="${BIN_DIR:-$HOME/.local/bin}"
KEEP_NODE_MODULES=0
DO_BUILD=1

while [ $# -gt 0 ]; do
  case "$1" in
    --bin-dir)           BIN_DIR="$2"; shift 2 ;;
    --bin-dir=*)         BIN_DIR="${1#*=}"; shift ;;
    --keep-node-modules) KEEP_NODE_MODULES=1; shift ;;
    --no-build)          DO_BUILD=0; shift ;;
    -h|--help)           grep '^#' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "install.sh: unknown argument '$1'" >&2; exit 2 ;;
  esac
done

SERVER_BUNDLE="$REPO_ROOT/dist/server.cjs"
CLI_BUNDLE="$REPO_ROOT/dist/cli.cjs"
SERVER_TARGET="$BIN_DIR/mysql-mcp-server"
CLI_TARGET="$BIN_DIR/mysql-mcp-cli"

command -v node >/dev/null 2>&1 || { echo "install.sh: 'node' not found on PATH (Node 18+ required)" >&2; exit 1; }

if [ "$DO_BUILD" -eq 1 ]; then
  command -v npm >/dev/null 2>&1 || { echo "install.sh: 'npm' not found on PATH (needed to build)" >&2; exit 1; }
  echo "==> Installing build dependencies..."
  if [ -f "$REPO_ROOT/package-lock.json" ]; then
    ( cd "$REPO_ROOT" && npm ci )
  else
    ( cd "$REPO_ROOT" && npm install )
  fi
  echo "==> Building self-contained bundle..."
  ( cd "$REPO_ROOT" && npm run build )
fi

[ -f "$SERVER_BUNDLE" ] || { echo "install.sh: $SERVER_BUNDLE not found (build it, or drop --no-build)" >&2; exit 1; }
[ -f "$CLI_BUNDLE" ] || { echo "install.sh: $CLI_BUNDLE not found (build it, or drop --no-build)" >&2; exit 1; }

echo "==> Installing executables to $BIN_DIR"
mkdir -p "$BIN_DIR"
install -m 0755 "$SERVER_BUNDLE" "$SERVER_TARGET"
install -m 0755 "$CLI_BUNDLE" "$CLI_TARGET"

if [ "$DO_BUILD" -eq 1 ] && [ "$KEEP_NODE_MODULES" -eq 0 ]; then
  echo "==> Removing node_modules (self-contained: not needed at runtime)"
  rm -rf "$REPO_ROOT/node_modules"
fi

echo "==> Done. Installed: $SERVER_TARGET and $CLI_TARGET"
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) echo ""
     echo "NOTE: $BIN_DIR is not on your PATH. Add it, e.g.:"
     echo "      echo 'export PATH=\"$BIN_DIR:\$PATH\"' >> ~/.bashrc && source ~/.bashrc" ;;
esac

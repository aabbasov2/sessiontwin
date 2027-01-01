#!/usr/bin/env sh
# One-command fallback installer for Session Twin self-hosted Company OS.
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/sessiontwin/sessiontwin/main/install.sh | sh
#   curl -fsSL https://raw.githubusercontent.com/sessiontwin/sessiontwin/main/install.sh | sh -s -- --demo
set -eu

REPO_URL="${SESSIONTWIN_REPO_URL:-https://github.com/sessiontwin/sessiontwin.git}"
BRANCH="${SESSIONTWIN_BRANCH:-main}"
INSTALL_DIR="${SESSIONTWIN_DIR:-$HOME/.sessiontwin/app}"

fail() {
  printf '✗ %s\n  → %s\n' "$1" "$2" >&2
  exit 3
}

# Prerequisite checks with one clear fix-it line each
command -v node >/dev/null 2>&1 || fail "node is not installed." "Install Node 22+ from https://nodejs.org and retry."
NODE_MAJOR=$(node -p 'Number(process.versions.node.split(".")[0])' 2>/dev/null || echo 0)
if [ "$NODE_MAJOR" -lt 22 ]; then
  fail "Node 22+ is required (found $(node -v 2>/dev/null || echo unknown))." "Install Node 22+ from https://nodejs.org and retry."
fi
command -v npm >/dev/null 2>&1 || fail "npm is not installed." "Install Node 22+ (npm ships with Node) and retry."
command -v git >/dev/null 2>&1 || fail "git is not installed." "Install git (https://git-scm.com/downloads) and retry."
command -v docker >/dev/null 2>&1 || fail "Docker is not installed." "Install Docker Desktop (macOS) or Docker Engine (Linux), start it, and retry."
docker info >/dev/null 2>&1 || fail "Docker daemon is not running." "Start Docker Desktop (macOS) or run 'sudo systemctl start docker' (Linux) and retry."

if [ ! -f "$INSTALL_DIR/bin/selfhost.mjs" ]; then
  printf 'sessiontwin: cloning %s (%s) into %s\n' "$REPO_URL" "$BRANCH" "$INSTALL_DIR"
  mkdir -p "$(dirname "$INSTALL_DIR")"
  git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$INSTALL_DIR"
fi

cd "$INSTALL_DIR"

if [ ! -d "$INSTALL_DIR/node_modules/vite" ]; then
  printf 'sessiontwin: installing office dependencies (npm ci)\n'
  npm ci --no-audit --no-fund
fi

if [ ! -d "$INSTALL_DIR/packages/morning/node_modules" ]; then
  printf 'sessiontwin: installing worker dependencies (npm ci --prefix packages/morning)\n'
  npm ci --no-audit --no-fund --prefix "$INSTALL_DIR/packages/morning"
fi

exec node "$INSTALL_DIR/bin/selfhost.mjs" quickstart "$@"

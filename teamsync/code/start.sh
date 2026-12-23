#!/bin/sh
# TeamSync demo: install dependencies, then build and serve the demo at http://localhost:3000
# pnpm comes from corepack (the version is pinned by package.json "packageManager"),
# which Node.js 22 and 24 include. Node.js 25 and later no longer include corepack:
# there a pnpm already on PATH is used (pnpm switches itself to the pinned version).
set -e
cd "$(dirname "$0")"
if command -v corepack >/dev/null 2>&1; then
  PNPM="corepack pnpm"
elif command -v pnpm >/dev/null 2>&1; then
  PNPM="pnpm"
else
  echo "TeamSync needs pnpm, which Node.js 22 and 24 include (through corepack)." >&2
  echo "Install Node.js 22 or 24 from https://nodejs.org, then run this again." >&2
  exit 1
fi
$PNPM install --frozen-lockfile
$PNPM run demo

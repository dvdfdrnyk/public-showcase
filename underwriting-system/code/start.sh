#!/bin/sh
# Underwriting system demo (sample data, no backend): install, then serve it at http://localhost:5190
set -e
cd "$(dirname "$0")/frontend"
npx --yes pnpm@10.7.1 install
npx --yes pnpm@10.7.1 dev

#!/bin/sh
# 23 Street marketing website: install dependencies, then serve it at http://localhost:5173
set -e
cd "$(dirname "$0")"
npm install
npm run dev

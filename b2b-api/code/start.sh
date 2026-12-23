#!/bin/sh
# B2B API stack (Postgres, backend, demo seed, dashboard): opens on http://localhost:5180
cd "$(dirname "$0")"
docker compose up --build

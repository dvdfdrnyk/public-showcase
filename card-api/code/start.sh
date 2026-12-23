#!/bin/sh
# Card API stack (API, Postgres, demo seed): serves the API at http://localhost:8080
cd "$(dirname "$0")"
docker compose up --build

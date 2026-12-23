#!/bin/sh
# Risk monitor, full local stack (monitor, card API, Postgres): open http://localhost:8000 once the seed step prints "Demo data ready"
cd "$(dirname "$0")"
docker compose up --build

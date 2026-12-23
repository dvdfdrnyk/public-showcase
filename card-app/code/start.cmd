@echo off
rem Card app, full local stack (app, card API, Postgres): open http://localhost:5173 once the seed step prints "Demo data ready"
cd /d "%~dp0"
docker compose up --build

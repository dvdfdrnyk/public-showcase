@echo off
rem B2B API stack (Postgres, backend, demo seed, dashboard): opens on http://localhost:5180
cd /d "%~dp0"
docker compose up --build

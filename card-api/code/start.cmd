@echo off
rem Card API stack (API, Postgres, demo seed): serves the API at http://localhost:8080
cd /d "%~dp0"
docker compose up --build

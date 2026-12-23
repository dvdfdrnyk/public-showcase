@echo off
rem Underwriting system demo (sample data, no backend): install, then serve it at http://localhost:5190
cd /d "%~dp0frontend"
call npx --yes pnpm@10.7.1 install || exit /b 1
call npx --yes pnpm@10.7.1 dev

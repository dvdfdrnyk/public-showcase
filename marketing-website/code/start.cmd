@echo off
rem 23 Street marketing website: install dependencies, then serve it at http://localhost:5173
cd /d "%~dp0"
call npm install || exit /b 1
call npm run dev

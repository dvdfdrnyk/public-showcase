@echo off
rem TeamSync demo: install dependencies, then build and serve the demo at http://localhost:3000
rem pnpm comes from corepack (the version is pinned by package.json "packageManager"),
rem which Node.js 22 and 24 include. Node.js 25 and later no longer include corepack:
rem there a pnpm already on PATH is used (pnpm switches itself to the pinned version).
cd /d "%~dp0"
set "PNPM="
where corepack >nul 2>nul
if not errorlevel 1 set "PNPM=corepack pnpm"
if not defined PNPM (
  where pnpm >nul 2>nul
  if not errorlevel 1 set "PNPM=pnpm"
)
if not defined PNPM (
  echo TeamSync needs pnpm, which Node.js 22 and 24 include ^(through corepack^).
  echo Install Node.js 22 or 24 from https://nodejs.org, then run this again.
  exit /b 1
)
call %PNPM% install --frozen-lockfile || exit /b 1
call %PNPM% run demo

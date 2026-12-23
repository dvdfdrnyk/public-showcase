@echo off
rem cloud-platform: install, run the CDK tests, then synthesize every stack (no AWS account needed)
cd /d "%~dp0infra"
call npm install || exit /b 1
call npm start

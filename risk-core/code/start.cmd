@echo off
rem risk-core: install, then run the test suite and the sample-portfolio demo
cd /d "%~dp0"
call npm install || exit /b 1
call npm start

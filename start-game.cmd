@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js 18 or later is required.
  pause
  exit /b 1
)
if not exist "node_modules\socket.io\package.json" goto install
if not exist "node_modules\cannon-es\package.json" goto install
if not exist "node_modules\three\package.json" goto install
goto run

:install
call npm.cmd ci
if errorlevel 1 (
  pause
  exit /b 1
)

:run
node server.js
if errorlevel 1 pause

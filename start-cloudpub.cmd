@echo off
setlocal
cd /d "%~dp0"
where clo.exe >nul 2>nul
if errorlevel 1 (
  echo CloudPub CLI ^(clo.exe^) is required. Install it and sign in first.
  pause
  exit /b 1
)
echo Publishing the already running game on port 5000 through CloudPub.
clo.exe publish http 5000 --name tupaya-igra-online
if errorlevel 1 pause

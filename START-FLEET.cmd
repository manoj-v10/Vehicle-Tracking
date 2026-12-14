@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22.14 or newer, then run START-FLEET.cmd again.
  pause
  exit /b 1
)
node -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit(major>22 || major===22 && minor>=14 ? 0 : 1)"
if errorlevel 1 (
  echo Fleet Control requires Node.js 22.14 or newer.
  pause
  exit /b 1
)
node --env-file-if-exists=.env dist/server.js --open
if errorlevel 1 pause

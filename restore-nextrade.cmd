@echo off
setlocal
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install the supported Windows x64 Node.js runtime.
  exit /b 1
)
node.exe "%~dp0scripts\restore-backup.mjs" "%~1"
exit /b %ERRORLEVEL%

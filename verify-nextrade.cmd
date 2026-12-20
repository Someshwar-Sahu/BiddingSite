@echo off
setlocal
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install the supported Windows x64 Node.js runtime.
  exit /b 1
)
node.exe "%~dp0scripts\release-integrity.mjs" %*
exit /b %ERRORLEVEL%

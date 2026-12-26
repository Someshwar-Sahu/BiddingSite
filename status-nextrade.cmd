@echo off
setlocal
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install the supported Node.js runtime and open a new Command Prompt.
  exit /b 1
)
node.exe "%~dp0scripts\windows-operations.mjs" status
exit /b %ERRORLEVEL%

@echo off
rem Desktop pet launcher. Foreground so errors stay visible.
rem 1) Electron must not inherit ELECTRON_RUN_AS_NODE (it would run as Node,
rem    create no window, and print nothing).
rem 2) Chromium's sandbox fails to initialise in some locked-down accounts and
rem    the process dies instantly with 0x80000003, so we pass --no-sandbox.
setlocal
set "ELECTRON_RUN_AS_NODE="
cd /d "%~dp0"

set "PET_ELECTRON=..\..\runtime\electron\electron.exe"
if not exist "%PET_ELECTRON%" set "PET_ELECTRON=node_modules\electron\dist\electron.exe"
if not exist "%PET_ELECTRON%" (
  echo [x] Electron runtime not found: %PET_ELECTRON%
  pause
  exit /b 1
)

echo [i] Electron : %PET_ELECTRON%
echo [i] App dir  : %CD%
echo.
"%PET_ELECTRON%" . --no-sandbox --enable-logging
set "PET_EXIT=%ERRORLEVEL%"
echo.
echo [i] exit code: %PET_EXIT%
if not "%PET_EXIT%"=="0" (
  echo [!] abnormal exit - run diagnose.cmd and send diagnose.txt
)
echo.
pause
endlocal

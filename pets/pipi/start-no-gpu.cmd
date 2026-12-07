@echo off
rem Fallback for remote desktop / broken GPU: software rendering.
setlocal
set "ELECTRON_RUN_AS_NODE="
cd /d "%~dp0"
set "PET_ELECTRON=..\..\runtime\electron\electron.exe"
if not exist "%PET_ELECTRON%" set "PET_ELECTRON=node_modules\electron\dist\electron.exe"
echo [i] software rendering mode
"%PET_ELECTRON%" . --enable-logging --disable-gpu --disable-gpu-compositing --in-process-gpu --no-sandbox
echo.
echo [i] exit code: %ERRORLEVEL%
echo.
pause
endlocal

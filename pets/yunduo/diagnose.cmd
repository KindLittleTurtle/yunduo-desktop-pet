@echo off
rem Collects environment facts into diagnose.txt. Double-click in Explorer.
setlocal
cd /d "%~dp0"
set "LOG=%~dp0diagnose.txt"
> "%LOG%" echo [diagnose] %DATE% %TIME%
>>"%LOG%" echo cwd=%CD%
>>"%LOG%" echo SESSIONNAME=%SESSIONNAME%
>>"%LOG%" echo ELECTRON_RUN_AS_NODE=%ELECTRON_RUN_AS_NODE%
set "ELECTRON_RUN_AS_NODE="

set "PET_ELECTRON=..\..\runtime\electron\electron.exe"
if not exist "%PET_ELECTRON%" set "PET_ELECTRON=node_modules\electron\dist\electron.exe"
>>"%LOG%" echo ELECTRON=%PET_ELECTRON%
if exist "%PET_ELECTRON%" (>>"%LOG%" echo ELECTRON_EXISTS=yes) else (>>"%LOG%" echo ELECTRON_EXISTS=no)
"%PET_ELECTRON%" --version >>"%LOG%" 2>&1

echo [1/3] version recorded.
echo.
echo [2/3] self-test WITHOUT --no-sandbox ...
"%PET_ELECTRON%" . --self-test >>"%LOG%" 2>&1
>>"%LOG%" echo SELFTEST_SANDBOXED=%ERRORLEVEL%
echo.
echo [3/3] self-test WITH --no-sandbox ...
"%PET_ELECTRON%" . --self-test --no-sandbox >>"%LOG%" 2>&1
>>"%LOG%" echo SELFTEST_NOSANDBOX=%ERRORLEVEL%
type "%LOG%"
echo.
pause
endlocal

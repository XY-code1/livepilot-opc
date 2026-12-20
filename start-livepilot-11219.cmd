@echo off
title LivePilot 11219
setlocal
set "PORT=11219"
set "HOST=127.0.0.1"
cd /d "%~dp0"

echo.
echo   ============================================
echo     LivePilot  -  port 11219
echo     http://127.0.0.1:11219
echo   ============================================
echo.
echo   Starting service, please wait...

start "LivePilot Server (11219)" /min cmd /c "set PORT=11219&&set HOST=127.0.0.1&&node server.js"

set /a n=0
:wait
set /a n+=1
curl.exe -s -o nul -m 1 http://127.0.0.1:11219/api/session >nul 2>&1
if %errorlevel% EQU 0 goto ready
if %n% GEQ 30 goto timeout
timeout /t 1 /nobreak >nul
goto wait

:ready
if not "%LIVEPILOT_NO_BROWSER%"=="1" start "" "http://127.0.0.1:11219"
echo.
echo   Service ready: http://127.0.0.1:11219
echo   To stop: close the "LivePilot Server (11219)" window.
echo.
timeout /t 5 >nul
exit /b 0

:timeout
echo.
echo   Timeout: check whether port 11219 is in use and Node.js is installed.
echo.
pause
exit /b 1

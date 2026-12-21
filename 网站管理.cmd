@echo off
chcp 65001 >nul
title Liubai Website Manager
setlocal
cd /d "%~dp0"

set "NODE="
where node >nul 2>nul && set "NODE=node"
if not defined NODE if exist "C:\Users\singning\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" set "NODE=C:\Users\singning\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if not defined NODE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE=%LOCALAPPDATA%\Programs\nodejs\node.exe"

if not defined NODE goto NONODE

set "PANEL_URL=http://127.0.0.1:4200/"

rem 面板已经在运行时，直接打开，不再重复启动服务。
"%NODE%" -e "fetch(process.argv[1],{signal:AbortSignal.timeout(1500)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" "%PANEL_URL%" >nul 2>nul
if not errorlevel 1 goto OPEN

"%NODE%" "%~dp0admin\server.mjs"

echo.
echo   Manager stopped.
pause
exit /b 0

:OPEN
if not defined PANEL_NO_OPEN start "" "%PANEL_URL%"
exit /b 0

:NONODE
echo.
echo   Node.js not found. Cannot start the manager.
echo.
pause
exit /b 1

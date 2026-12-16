@echo off
setlocal
chcp 65001 >nul
title Antigravity zh-CN plugin
set "AGZH_EXE="
for %%P in ("%LOCALAPPDATA%\Programs\Antigravity\Antigravity.exe" "%ProgramFiles%\Antigravity\Antigravity.exe" "%ProgramFiles(x86)%\Antigravity\Antigravity.exe") do (
  if not defined AGZH_EXE if exist "%%~P" set "AGZH_EXE=%%~P"
)
if defined AGZH_EXE goto run
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo [X] Antigravity.exe not found. Please install Antigravity first.
  goto end
)
node "%~dp0plugin\installer.js" uninstall %*
goto end
:run
set ELECTRON_RUN_AS_NODE=1
"%AGZH_EXE%" "%~dp0plugin\installer.js" uninstall %*
set ELECTRON_RUN_AS_NODE=
:end
echo.
pause

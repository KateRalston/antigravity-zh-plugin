@echo off
rem Called by the MSI package: %1 = install / uninstall
setlocal
chcp 65001 >nul
set "AGZH_EXE=%LOCALAPPDATA%\Programs\Antigravity\Antigravity.exe"
if not exist "%AGZH_EXE%" exit /b 2
set ELECTRON_RUN_AS_NODE=1
"%AGZH_EXE%" "%~dp0installer.js" %1 --gui
exit /b %errorlevel%

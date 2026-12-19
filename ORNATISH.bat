@echo off
chcp 65001 >nul
title Makhsudov AI Agent - o'rnatish
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
echo.
pause

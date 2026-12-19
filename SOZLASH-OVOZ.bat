@echo off
chcp 65001 >nul
cd /d "%~dp0bot"
node setup.js --voice
echo.
pause

@echo off
chcp 65001 >nul
title Kibriddin: qo'ng'iroq, Gemini va Obsidian sozlash
cd /d "%~dp0bot"
node call\wizard.js
echo.
pause

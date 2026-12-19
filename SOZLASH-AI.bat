@echo off
chcp 65001 >nul
title Makhsudov Agents: ko'p-AI zaxira va model sozlash
cd /d "%~dp0bot"
node call\ai-wizard.js
echo.
pause

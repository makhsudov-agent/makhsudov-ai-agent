@echo off
chcp 65001 >nul
title Agent Telegram akkauntini ulash
cd /d "%~dp0bot\call"
if not exist ".venv\Scripts\python.exe" (
  echo Avval SOZLASH-QONGIROQ.bat ni ishga tushiring.
  pause
  exit /b 1
)
.venv\Scripts\python.exe setup_call.py
echo.
pause

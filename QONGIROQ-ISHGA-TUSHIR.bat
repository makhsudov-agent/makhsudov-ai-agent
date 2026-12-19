@echo off
chcp 65001 >nul
title Kibriddin qo'ng'iroq sidecar
cd /d "%~dp0bot\call"
if not exist ".venv\Scripts\python.exe" (
  echo Avval SOZLASH-QONGIROQ.bat ni ishga tushiring.
  pause
  exit /b 1
)
if not exist "kibriddin_call.session" (
  echo Telegram akkaunt hali ulanmagan. Avval SOZLASH-QONGIROQ.bat ni ishga tushiring.
  pause
  exit /b 1
)
:loop
.venv\Scripts\python.exe sidecar.py
echo.
echo Sidecar to'xtadi. 8 soniyadan keyin qayta ishga tushadi (to'xtatish uchun oynani yoping)...
timeout /t 8 /nobreak >nul
goto loop

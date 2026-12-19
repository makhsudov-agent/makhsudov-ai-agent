@echo off
chcp 65001 >nul
title Makhsudov agents - Telegram bot & AI Jamoasi
cd /d "%~dp0bot"
if not exist ".env" (
  echo Bot hali sozlanmagan. Avval SOZLASH.bat ni ishga tushiring.
  pause
  exit /b 1
)
:loop
node bot.js
if %errorlevel%==3 (
  echo.
  echo Bot allaqachon ishlayapti ^(boshqa oyna yoki avto-ishga tushirish^). Ikkinchi nusxa kerak emas.
  pause
  exit /b 3
)
echo.
echo Bot to'xtadi. 5 soniyadan keyin qayta ishga tushadi (to'xtatish uchun oynani yoping)...
timeout /t 5 /nobreak >nul
goto loop

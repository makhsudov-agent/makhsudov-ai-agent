@echo off
chcp 65001 >nul
title Makhsudov Agents - Windows Ilovasi
cd /d "%~dp0"

if exist "dist\win-unpacked\Makhsudov Agents.exe" (
  echo Makhsudov Agents Desktop ishga tushmoqda...
  start "" "dist\win-unpacked\Makhsudov Agents.exe"
  exit /b 0
)

echo Makhsudov Agents dasturi ishga tushmoqda...
npm start

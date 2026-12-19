@echo off
chcp 65001 >nul
REM Botni (va sozlangan bo'lsa qo'ng'iroq sidecar'ini) oynasiz, fonda ishga tushiradi. Holat: bot\logs\
cd /d "%~dp0bot"
if not exist ".env" ( echo Avval SOZLASH.bat ni ishga tushiring. & pause & exit /b 1 )
start "" powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0bot\run-hidden.ps1"
echo Bot fonda ishga tushirildi. Panel: Telegramda /panel
timeout /t 3 >nul

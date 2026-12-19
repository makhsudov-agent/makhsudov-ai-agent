@echo off
chcp 65001 >nul
cd /d "%~dp0"
set TASK=KibriddinBot
echo.
echo Bot Windows'ga kirganingizda YASHIRIN (oynasiz) ishga tushadigan qilinadi.
echo Vazifa nomi: %TASK%. O'chirish uchun: AVTO-OCHIR.bat
echo.
if not exist "bot\.env" (
  echo Avval SOZLASH.bat ni ishga tushiring ^(bot/.env yo'q^).
  pause
  exit /b 1
)
schtasks /Create /TN "%TASK%" /SC ONLOGON /TR "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"%~dp0bot\run-hidden.ps1\"" /RL LIMITED /F
if errorlevel 1 (
  echo.
  echo Task Scheduler ishlamadi. Startup papkasi usuli sinab ko'riladi...
  > "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\KibriddinBot.vbs" echo CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File ""%~dp0bot\run-hidden.ps1""", 0, False
  if errorlevel 1 ( echo Xato: avto-ishga tushirish sozlanmadi. & pause & exit /b 1 )
  echo Startup papkasiga qo'shildi. Keyingi kirishda bot o'zi ishga tushadi.
  pause
  exit /b 0
)
echo.
echo Tayyor. Bot keyingi kirishda o'zi ishga tushadi.
echo Hozir ham ishga tushirish uchun avval ochiq bot oynasini ^(BOTNI-ISHGA-TUSHIR.bat^) yoping, keyin quyidagini bajaring:
echo     schtasks /Run /TN %TASK%
echo ^(Ikki nusxa bir vaqtda ishlamaydi: ikkinchisi o'zi to'xtaydi.^)
echo.
pause

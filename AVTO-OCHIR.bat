@echo off
chcp 65001 >nul
cd /d "%~dp0"
set TASK=KibriddinBot
echo.
echo Avto-ishga tushirish o'chiriladi...
schtasks /End /TN "%TASK%" >nul 2>&1
schtasks /Delete /TN "%TASK%" /F
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\KibriddinBot.vbs" >nul 2>&1
echo.
echo Tayyor. Hozir yashirin ishlab turgan bot bo'lsa, u to'xtamaydi: uni to'xtatish uchun
echo bot\data\bot.lock faylidagi PID ni Task Manager'dan ^(node.exe^) yoping yoki kompyuterni qayta yoqing.
echo.
pause

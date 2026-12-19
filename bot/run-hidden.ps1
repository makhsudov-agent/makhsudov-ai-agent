# Botni yashirin rejimda doimiy ishga tushiradi: qulasa 5 soniyadan keyin qayta yoqadi.
# AVTO-ISHGA-TUSHIR.bat yaratgan Windows vazifasi (Task Scheduler) shu skriptni chaqiradi.
$ErrorActionPreference = 'Continue'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $dir
$logDir = Join-Path $dir 'logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir 'autostart.log'
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node -and (Test-Path "$env:ProgramFiles\nodejs\node.exe")) { $node = "$env:ProgramFiles\nodejs\node.exe" }
# Agentlar (claude) va Git Bash PATH'da bo'lishi uchun (yangi o'rnatishdan keyin ham)
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') + ";$env:APPDATA\npm"
if (-not $env:CLAUDE_CODE_GIT_BASH_PATH -and (Test-Path "$env:ProgramFiles\Git\bin\bash.exe")) { $env:CLAUDE_CODE_GIT_BASH_PATH = "$env:ProgramFiles\Git\bin\bash.exe" }
if (-not $node) { Add-Content $log ("{0} node topilmadi" -f (Get-Date -Format s)); exit 1 }

# Qo'ng'iroq sidecar'i sozlangan bo'lsa, u ham yashirin yoqiladi
$sidecar = Join-Path $dir 'call\run-sidecar.ps1'
if ((Test-Path $sidecar) -and (Test-Path (Join-Path $dir 'call\kibriddin_call.session'))) {
  Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File',"`"$sidecar`"") -WindowStyle Hidden
}

while ($true) {
  Add-Content $log ("{0} bot ishga tushmoqda" -f (Get-Date -Format s))
  # cmd orqali: loglar UTF-8 holida yoziladi (PowerShell 5.1 *>> ularni UTF-16 qilib buzar edi)
  & cmd.exe /c "`"$node`" bot.js >> `"$log`" 2>&1"
  $code = $LASTEXITCODE
  Add-Content $log ("{0} bot to'xtadi (kod {1})" -f (Get-Date -Format s), $code)
  if ($code -eq 3) { break }   # boshqa nusxa allaqachon ishlayapti
  Start-Sleep -Seconds 5
}

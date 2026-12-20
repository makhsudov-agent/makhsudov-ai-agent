# Agent Telegram accountini setup ustasi orqali QR/code bilan ulash.
# Session, API hash va tokenlar renderer'ga berilmaydi; faqat lokal runtime'da saqlanadi.
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$botDir = Split-Path -Parent $dir
$dataDir = if ($env:BOT_DATA_DIR) { $env:BOT_DATA_DIR } else { Join-Path $botDir 'data' }
$envFile = if ($env:BOT_ENV_FILE) { $env:BOT_ENV_FILE } else { Join-Path $botDir '.env' }
$logDir = if ($env:BOT_LOG_DIR) { $env:BOT_LOG_DIR } else { Join-Path $botDir 'logs' }
$runtimeCallDir = Join-Path $dataDir 'call'
$sourcePy = Join-Path $dir '.venv\Scripts\python.exe'
$runtimePy = Join-Path $runtimeCallDir '.venv\Scripts\python.exe'
$py = if ($env:CALL_PYTHON) { $env:CALL_PYTHON } elseif (Test-Path $sourcePy) { $sourcePy } else { $runtimePy }
$sourceSession = Join-Path $dir 'kibriddin_call'
$runtimeSession = Join-Path $runtimeCallDir 'kibriddin_call'
$session = if ($env:CALL_SESSION) { $env:CALL_SESSION } elseif (Test-Path ($sourceSession + '.session')) { $sourceSession } else { $runtimeSession }
$session = $session -replace '\.session$',''
$requirements = Join-Path $dir 'requirements.txt'
New-Item -ItemType Directory -Force $runtimeCallDir, $logDir | Out-Null

if (-not (Test-Path $py)) {
  $python = (Get-Command python -ErrorAction SilentlyContinue).Source
  if (-not $python) { Write-Error 'Python topilmadi: avval Python 3.12 o\'rnating'; exit 1 }
  Write-Output "Sidecar Python muhiti yaratilmoqda: $py"
  & $python -m venv (Join-Path $runtimeCallDir '.venv')
  if ($LASTEXITCODE -ne 0) { Write-Error 'Python venv yaratilmadi'; exit 1 }
  if (Test-Path $requirements) {
    & $py -m pip install --quiet --upgrade -r $requirements
    if ($LASTEXITCODE -ne 0) { Write-Error 'Sidecar Python paketlari o\'rnatilmadi'; exit 1 }
  }
}

$env:BOT_ENV_FILE = $envFile
$env:BOT_DATA_DIR = $dataDir
$env:BOT_LOG_DIR = $logDir
$env:CALL_SESSION = $session
$env:CALL_PYTHON = $py
$env:PYTHONIOENCODING = 'utf-8'
$env:PYTHONUNBUFFERED = '1'
$env:LOGIN_QR_ONLY = '1'
$env:LOGIN_MODE = '1'
& $py (Join-Path $dir 'setup_call.py')
exit $LASTEXITCODE

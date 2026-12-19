# Qo'ng'iroq sidecar'ini yashirin rejimda doimiy ishga tushiradi.
# Manba rejimida bot/call ichidagi .venv va sessiya ishlatiladi.
# Paketlangan režimda BOT_DATA_DIR/BOT_ENV_FILE userData yo'llarini ko'rsatadi.
$ErrorActionPreference = 'Continue'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$botDir = Split-Path -Parent $dir
Set-Location $dir

$dataDir = if ($env:BOT_DATA_DIR) { $env:BOT_DATA_DIR } else { Join-Path $botDir 'data' }
$envFile = if ($env:BOT_ENV_FILE) { $env:BOT_ENV_FILE } else { Join-Path $botDir '.env' }
$logDir = if ($env:BOT_LOG_DIR) { $env:BOT_LOG_DIR } else { Join-Path $botDir 'logs' }
$runtimeCallDir = Join-Path $dataDir 'call'
$log = Join-Path $logDir 'sidecar.log'
New-Item -ItemType Directory -Force $runtimeCallDir, $logDir | Out-Null

$sourcePy = Join-Path $dir '.venv\Scripts\python.exe'
$runtimePy = Join-Path $runtimeCallDir '.venv\Scripts\python.exe'
$py = if ($env:CALL_PYTHON) { $env:CALL_PYTHON } elseif (Test-Path $sourcePy) { $sourcePy } else { $runtimePy }
$sourceSession = Join-Path $dir 'kibriddin_call'
$runtimeSession = Join-Path $runtimeCallDir 'kibriddin_call'
$session = if ($env:CALL_SESSION) { $env:CALL_SESSION } elseif (Test-Path ($sourceSession + '.session')) { $sourceSession } else { $runtimeSession }
$session = $session -replace '\.session$',''
$requirements = Join-Path $dir 'requirements.txt'

# Bitta nusxa: ikki sidecar bitta Telegram sessiyasini bir vaqtda ishlatsa, sessiya buziladi
$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'Global\MakhsudovAgentSidecar', [ref]$created)
if (-not $created) { Add-Content $log ("{0} sidecar allaqachon ishlayapti, ikkinchi nusxa chiqib ketdi" -f (Get-Date -Format s)); exit 0 }

$env:PYTHONIOENCODING = 'utf-8'
$env:PYTHONUNBUFFERED = '1'
# Sessiya yo'q bo'lsa Python muhitini boshlab o'rnatmaymiz; aniq sabab bilan chiqamiz.
if (-not (Test-Path ($session + '.session'))) {
  Add-Content $log 'agent Telegram akkaunti ulanmagan: AGENT-AKKAUNTNI-ULASH.bat bilan ulang'
  exit 4
}
try {
  # Paketlangan build .venv va sessiyani saqlamaydi: birinchi ishga tushirishda
  # Python muhitini userData ichidagi runtimeCallDir ga yaratamiz.
  if (-not (Test-Path $py)) {
    $python = (Get-Command python -ErrorAction SilentlyContinue).Source
    if (-not $python) { Add-Content $log 'Python topilmadi: sidecar muhiti yaratilmadi'; exit 1 }
    Add-Content $log ("{0} sidecar Python muhiti yaratilmoqda: {1}" -f (Get-Date -Format s), $py)
    & $python -m venv (Join-Path $runtimeCallDir '.venv')
    if ($LASTEXITCODE -ne 0) { Add-Content $log 'Python venv yaratilmadi'; exit 1 }
    if (Test-Path $requirements) {
      & $py -m pip install --quiet --upgrade -r $requirements
      if ($LASTEXITCODE -ne 0) { Add-Content $log "sidecar Python paketlari o'rnatilmadi"; exit 1 }
    }
  }
  $env:BOT_ENV_FILE = $envFile
  $env:BOT_DATA_DIR = $dataDir
  $env:BOT_LOG_DIR = $logDir
  $env:CALL_SESSION = $session
  $env:CALL_PYTHON = $py
  while ($true) {
    Add-Content $log ("{0} sidecar ishga tushmoqda" -f (Get-Date -Format s))
    # cmd orqali: log UTF-8 holida yoziladi
    & cmd.exe /c "`"$py`" sidecar.py >> `"$log`" 2>&1"
    $code = $LASTEXITCODE
    Add-Content $log ("{0} sidecar to'xtadi (kod {1})" -f (Get-Date -Format s), $code)
    # 4 = agent akkaunti ulanmagan: tez-tez qayta urinmaymiz
    if ($code -eq 4) { Start-Sleep -Seconds 120 } else { Start-Sleep -Seconds 8 }
  }
} finally { $mutex.ReleaseMutex() }

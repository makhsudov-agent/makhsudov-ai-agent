# Electron yopilgach NSIS installer'ni silent in-place rejimida ishga tushiradi.
# Maxfiy kalit/token saqlanmaydi: faqat lokal fayllar, PID va SHA-256.
param(
  [Parameter(Mandatory=$true)][string]$ConfigPath,
  [string]$CurrentExe = '',
  [string]$LogFile = ''
)

$ErrorActionPreference = 'Stop'
$config = $null
$installed = $false
function Write-UpdateLog {
  param([string]$Message)
  $logPath = if ($null -ne $config -and $config.logFile) { $config.logFile } else { $LogFile }
  if ($logPath) {
    try { Add-Content -LiteralPath $logPath -Value "$((Get-Date).ToString('o')) $Message" -Encoding UTF8 } catch { }
  }
}

try {
  $config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
  $deadline = (Get-Date).AddSeconds(60)
  while ((Get-Date) -lt $deadline) {
    $process = Get-Process -Id $config.appPid -ErrorAction SilentlyContinue
    if ($null -eq $process) { break }
    Start-Sleep -Milliseconds 250
  }
  $process = Get-Process -Id $config.appPid -ErrorAction SilentlyContinue
  if ($null -ne $process) { throw 'Eski ilova 60 soniyada yopilmadi' }

  # Installerni o'zgartirishdan oldin hashni yana tekshiramiz.
  $actual = (Get-FileHash -LiteralPath $config.installer -Algorithm SHA256).Hash.ToLower()
  if ($actual -ne $config.sha256.ToLower()) { throw 'Installer SHA-256 o‘zgardi; o‘rnatish bekor qilindi' }

  # NSIS /D parametrini oxirgi argument sifatida, bo'sh joie'larsiz beramiz.
  $startInfo = New-Object System.Diagnostics.ProcessStartInfo
  $startInfo.FileName = $config.installer
  $startInfo.Arguments = "/S /D=$($config.installDir)"
  $startInfo.UseShellExecute = $false
  $startInfo.CreateNoWindow = $true
  $installer = [System.Diagnostics.Process]::Start($startInfo)
  $installer.WaitForExit()
  if ($installer.ExitCode -ne 0) { throw "NSIS installer kodi $($installer.ExitCode)" }
  if (-not (Test-Path -LiteralPath $config.targetExe)) { throw "Yangilangan EXE topilmadi: $($config.targetExe)" }

  Write-UpdateLog "Update muvaffaqiyatli o‘rnatildi: $($config.targetExe)"
  $installed = $true
} catch {
  if ($null -ne $config) { Write-UpdateLog "Update xatosi: $($_.Exception.Message)" }
}

# Muvaffaqiyatda yangi exe, xato yoki timeout’da eskı nusxa ochiladi.
# NSIS runAfterFinish ham ochishi mumkin; single-instance lock ikki nusxani oldini oladi.
$fallbackExe = if ($null -ne $config) { $config.currentExe } else { $CurrentExe }
if ($null -ne $config -and $installed -and (Test-Path -LiteralPath $config.targetExe)) {
  Start-Process -FilePath $config.targetExe -WorkingDirectory $config.installDir
} elseif ($fallbackExe -and (Test-Path -LiteralPath $fallbackExe)) {
  Start-Process -FilePath $fallbackExe -WorkingDirectory (Split-Path -Parent $fallbackExe)
}
try { Remove-Item -LiteralPath $ConfigPath -Force -ErrorAction SilentlyContinue } catch { }

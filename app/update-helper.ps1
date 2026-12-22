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

  # NSIS /D parametri oxirgi bo'lishi va yo'l tirnoqsiz yoziladi (bo'sh joy bo'lsa ham).
  # Faqat to'liq Windows backslash yo'li ishlatiladi.
  $installDir = [System.IO.Path]::GetFullPath($config.installDir)
  $targetExe = [System.IO.Path]::GetFullPath($config.targetExe)
  # Qo'ng'iroq xizmati botdan mustaqil ishlaydi: to'xtatilmasa, papkani band qiladi va eski kodda qoladi.
  # Faqat shu o'rnatilgan nusxaning kuzatuvchisi va uning bolalari to'xtatiladi; yangi bot uni o'zi yoqadi.
  $watchScript = Join-Path $installDir 'resources\app.asar.unpacked\bot\call\run-sidecar.ps1'
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($watchScript, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 } |
    ForEach-Object { try { Start-Process -FilePath taskkill.exe -ArgumentList "/PID $($_.ProcessId) /T /F" -WindowStyle Hidden -Wait } catch { } }

  $startInfo = New-Object System.Diagnostics.ProcessStartInfo
  $startInfo.FileName = $config.installer
  # /D qiymati tirnoqsiz va eng oxirida turadi: tirnoq bilan NSIS yo'lni buzadi (C:\Users -> C\Users).
  # Rejim aniq beriladi: aks holda eski "barcha foydalanuvchilar" yozuvi o'rnatishni boshqa joyga buradi.
  $perUser = $installDir.StartsWith($env:LOCALAPPDATA, [System.StringComparison]::OrdinalIgnoreCase)
  $modeArg = if ($perUser) { '/currentuser' } else { '/allusers' }
  $startInfo.Arguments = '/S ' + $modeArg + ' /D=' + $installDir
  $startInfo.UseShellExecute = $false
  $startInfo.CreateNoWindow = $true
  $installer = [System.Diagnostics.Process]::Start($startInfo)
  $installer.WaitForExit()
  if ($installer.ExitCode -ne 0) { throw "NSIS installer kodi $($installer.ExitCode)" }
  if (-not (Test-Path -LiteralPath $targetExe)) { throw "Yangilangan EXE topilmadi: $targetExe" }
  $expectedVersion = [string]$config.expectedVersion
  if ($expectedVersion) {
    $actualVersion = (Get-Item -LiteralPath $targetExe).VersionInfo.ProductVersion
    if ($actualVersion -notmatch ('^' + [regex]::Escape($expectedVersion) + '(?:\.0)?$')) {
      throw "Update versiyasi tekshirilmadi: kutilgan $expectedVersion, actual $actualVersion"
    }
  }

  Write-UpdateLog "Update muvaffaqiyatli o‘rnatildi: $targetExe (versiya $expectedVersion)"
  $installed = $true
} catch {
  if ($null -ne $config) { Write-UpdateLog "Update xatosi: $($_.Exception.Message)" }
}

# Muvaffaqiyatda yangi exe, xato yoki timeout’da eskı nusxa ochiladi.
# NSIS runAfterFinish ham ochishi mumkin; single-instance lock ikki nusxani oldini oladi.
$fallbackExe = if ($null -ne $config) { $config.currentExe } else { $CurrentExe }
if ($null -ne $config -and $installed -and (Test-Path -LiteralPath $targetExe)) {
  Start-Process -FilePath $targetExe -WorkingDirectory $installDir
} elseif ($fallbackExe -and (Test-Path -LiteralPath $fallbackExe)) {
  Start-Process -FilePath $fallbackExe -WorkingDirectory (Split-Path -Parent $fallbackExe)
}
try { Remove-Item -LiteralPath $ConfigPath -Force -ErrorAction SilentlyContinue } catch { }

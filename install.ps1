#Requires -Version 5.1
<#
  Makhsudov AI Agent - bitta o'rnatuvchi (Windows 10/11).

  Nima qiladi (har bir o'rnatishdan oldin so'raydi):
    1. Kerakli dasturlarni tekshiradi va yo'q bo'lsa winget orqali o'rnatadi:
       Node.js 22+ (LTS), Git (Git Bash), Python 3.12, ffmpeg, Claude Code CLI, ixtiyoriy cloudflared.
    2. Dastur (Electron dashboard) uchun npm paketlarini o'rnatadi.
    3. Qo'ng'iroq (bot/call/.venv), ovoz (bot/tts/.venv) va kompyuter boshqaruvi (bot/tools/.venv) uchun Python muhitlarini yaratadi.
    4. Sozlash ustasini ishga tushiradi: Telegram bot tokeni va egasining ID'si (bot/.env).
       Keyin ixtiyoriy: ovoz (Gemini), qo'ng'iroq (agent Telegram hisobi), zaxira AI kalitlari.
    5. Ish stolida "Makhsudov Agents" yorlig'ini yaratadi.

  Ishga tushirish: ORNATISH.bat ni ikki marta bosing.
  Qayta ishga tushirish xavfsiz: tayyor qismlar o'tkazib yuboriladi.

  Kalitlar:
    -Yes        hamma savolga "ha" (avtomatik o'rnatish)
    -SkipApp    Electron dasturini o'rnatmaslik (faqat Telegram bot)
    -SkipCall   qo'ng'iroq uchun Python muhitini o'rnatmaslik
    -Test       oxirida bot sinovlarini ishga tushirish
#>
param([switch]$Yes, [switch]$SkipApp, [switch]$SkipCall, [switch]$Test)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Bot = Join-Path $Root 'bot'
$Problems = New-Object System.Collections.ArrayList

function Step($t) { Write-Host ''; Write-Host "== $t" -ForegroundColor Cyan }
function Ok($t) { Write-Host "  [OK] $t" -ForegroundColor Green }
function Warn($t) { Write-Host "  [!]  $t" -ForegroundColor Yellow }
function Bad($t) { Write-Host "  [X]  $t" -ForegroundColor Red; [void]$Problems.Add($t) }
function Ask($q) {
  if ($Yes) { return $true }
  $a = Read-Host "  $q  (Enter = ha, n = yo'q)"
  return -not ($a -match '^\s*(n|no|yoq|yo.q)\s*$')
}
function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Has($cmd) { return [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Winget-Install($id, $name) {
  if (-not (Has 'winget')) { Bad "$name yo'q va winget topilmadi. $name ni qo'lda o'rnating."; return $false }
  if (-not (Ask "$name o'rnatilsinmi? (winget, paket litsenziyasiga rozilik bildiriladi)")) { Warn "$name o'tkazib yuborildi"; return $false }
  & winget install --id $id -e --silent --accept-package-agreements --accept-source-agreements
  $code = $LASTEXITCODE
  Refresh-Path
  if ($code -ne 0) { Warn "winget $id kodi: $code (allaqachon o'rnatilgan bo'lishi mumkin)" }
  return $true
}
function Node-Major {
  try { $v = & node --version 2>$null; if ($v -match '^v(\d+)') { return [int]$Matches[1] } } catch { }
  return 0
}
function Find-Python312 {
  if (Has 'py') {
    try { $p = & py -3.12 -c "import sys; print(sys.executable)" 2>$null; if ($LASTEXITCODE -eq 0 -and $p) { return $p.Trim() } } catch { }
  }
  foreach ($c in @("$env:LOCALAPPDATA\Programs\Python\Python312\python.exe", "$env:ProgramFiles\Python312\python.exe")) {
    if (Test-Path $c) { return $c }
  }
  $cmd = Get-Command python -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source -notmatch 'WindowsApps') {
    try { $v = & $cmd.Source --version 2>$null; if ($v -match '3\.12\.') { return $cmd.Source } } catch { }
  }
  return $null
}
function New-Venv($dir, $req, $label) {
  $py = Find-Python312
  if (-not $py) { Bad "$label`: Python 3.12 topilmadi"; return }
  $vpy = Join-Path $dir '.venv\Scripts\python.exe'
  if (-not (Test-Path $vpy)) {
    Write-Host "  $label uchun Python muhiti yaratilmoqda..."
    & $py -m venv (Join-Path $dir '.venv')
    if ($LASTEXITCODE -ne 0) { Bad "$label`: venv yaratilmadi"; return }
  }
  & $vpy -m pip install --disable-pip-version-check -q --upgrade pip | Out-Null
  & $vpy -m pip install --disable-pip-version-check -q -r $req
  if ($LASTEXITCODE -eq 0) { Ok "$label`: Python paketlari tayyor" } else { Bad "$label`: pip install xatosi ($req)" }
}

Write-Host ''
Write-Host '  Makhsudov AI Agent - o''rnatish' -ForegroundColor White
Write-Host "  Papka: $Root"
if ($Root -match 'OneDrive') { Warn "Loyiha OneDrive ichida: sinxronlash fayllarni sekinlashtirishi mumkin. Tavsiya: C:\MakhsudovAgent kabi papka." }

# ---------------------------------------------------------------- 1. dasturlar
Step '1/5  Kerakli dasturlar'
if ((Node-Major) -lt 22) {
  Warn "Node.js 22+ kerak (hozir: $(if ((Node-Major) -gt 0) { 'v' + (Node-Major) } else { 'yo''q' }))"
  [void](Winget-Install 'OpenJS.NodeJS.LTS' 'Node.js LTS')
}
if ((Node-Major) -ge 22) { Ok "Node.js v$(Node-Major)" } else { Bad 'Node.js 22+ o''rnatilmadi: https://nodejs.org dan LTS ni o''rnating va qayta ishga tushiring' }

if (-not (Has 'git')) { [void](Winget-Install 'Git.Git' 'Git (Git Bash)') }
if (Has 'git') { Ok 'Git' } else { Bad 'Git o''rnatilmadi: Claude Code Windows''da Git Bash talab qiladi (https://git-scm.com)' }

if (-not $SkipCall) {
  if (-not (Find-Python312)) { [void](Winget-Install 'Python.Python.3.12' 'Python 3.12') }
  if (Find-Python312) { Ok "Python 3.12: $(Find-Python312)" } else { Bad 'Python 3.12 topilmadi (qo''ng''iroq va ovoz uchun kerak): https://www.python.org/downloads/release/python-31210/' }
}

if (-not (Has 'ffmpeg')) { [void](Winget-Install 'Gyan.FFmpeg' 'ffmpeg') }
if (Has 'ffmpeg') { Ok 'ffmpeg' } else { Warn 'ffmpeg yo''q: ovozli xabarlar va qo''ng''iroq ishlamaydi' }

if (-not (Has 'claude')) {
  if ((Node-Major) -ge 22 -and (Ask 'Claude Code CLI o''rnatilsinmi? (npm, agentlar jamoasi uchun kerak)')) {
    & npm install -g @anthropic-ai/claude-code --no-fund --no-audit
    Refresh-Path
  }
}
if (Has 'claude') {
  Ok 'Claude Code CLI'
  if (-not (Test-Path (Join-Path $env:USERPROFILE '.claude\.credentials.json'))) {
    Warn 'Claude Code''ga hali kirilmagan. Agentlar jamoasi ishlashi uchun bir marta kiring.'
    if (Ask 'Hozir kirasizmi? (claude ochiladi: /login ni bajaring, keyin /exit)') { & claude }
  }
} else { Bad 'Claude Code CLI yo''q: npm install -g @anthropic-ai/claude-code' }

if (-not (Has 'cloudflared')) {
  Write-Host '  cloudflared ixtiyoriy: Telegram Mini App (dashboard Telegram ichida) server bo''lmasa shu orqali ochiladi.'
  [void](Winget-Install 'Cloudflare.cloudflared' 'cloudflared (Mini App tunneli)')
}
if (Has 'cloudflared') { Ok 'cloudflared' }

# ---------------------------------------------------------------- 2. npm
Step '2/5  Dastur paketlari (Electron dashboard)'
if ($SkipApp) { Warn 'o''tkazib yuborildi (-SkipApp)' }
elseif ((Node-Major) -lt 22) { Bad 'Node.js yo''q: npm paketlari o''rnatilmadi' }
else {
  Push-Location $Root
  try {
    if (Test-Path 'package-lock.json') { & npm ci --no-fund --no-audit } else { & npm install --no-fund --no-audit }
    if ($LASTEXITCODE -eq 0) { Ok 'npm paketlari tayyor' } else { Bad 'npm o''rnatish xatosi' }
    # Electron 44+ dastur faylini birinchi ochilishda yuklaydi; npm 11 o'rnatish skriptlarini bloklashi mumkin, shuning uchun hozir yuklab olamiz
    if (Test-Path 'node_modules\electron\install.js') {
      & node 'node_modules\electron\install.js'
      if ($LASTEXITCODE -eq 0 -and (Test-Path 'node_modules\electron\path.txt')) { Ok 'Electron yuklab olindi' } else { Warn 'Electron yuklanmadi: dastur birinchi ochilganda qayta urinadi' }
    }
  } finally { Pop-Location }
}

# ---------------------------------------------------------------- 3. python
Step '3/5  Ovoz va qo''ng''iroq uchun Python muhitlari'
if ($SkipCall) { Warn 'o''tkazib yuborildi (-SkipCall)' }
else {
  New-Venv (Join-Path $Bot 'tts') (Join-Path $Bot 'tts\requirements.txt') 'Ovozli javob (edge-tts)'
  New-Venv (Join-Path $Bot 'call') (Join-Path $Bot 'call\requirements.txt') 'Qo''ng''iroq (Telethon + py-tgcalls)'
  New-Venv (Join-Path $Bot 'tools') (Join-Path $Bot 'tools\requirements.txt') 'Kompyuter boshqaruvi (pyautogui)'
}

# ---------------------------------------------------------------- 4. sozlash
Step '4/5  Sozlash'
Push-Location $Bot
try {
  if (-not (Test-Path '.env')) {
    Write-Host '  Telegram bot tokeni kerak: Telegramda @BotFather -> /newbot -> tokenni nusxalang.'
    & node setup.js
  } else { Ok 'bot/.env mavjud (qayta sozlash: SOZLASH.bat)' }
  if (Test-Path '.env') {
    if (Ask 'Ovoz (Gemini: ovozli xabarni tushunish va jonli qo''ng''iroq) sozlansinmi? Bepul kalit: aistudio.google.com') { & node setup.js --voice }
    if (-not $SkipCall -and (Ask 'Qo''ng''iroq va agent Telegram hisobi sozlansinmi? (ikkinchi Telegram hisob, api_id/api_hash kerak)')) { & node call\wizard.js }
    if (Ask 'Zaxira AI kalitlari (Groq, Cohere va boshqalar) sozlansinmi?') { & node call\ai-wizard.js }
  } else { Bad 'bot/.env yaratilmadi: SOZLASH.bat ni qayta ishga tushiring' }
} finally { Pop-Location }

# ---------------------------------------------------------------- 5. yorliq
Step '5/5  Yorliq'
try {
  $desk = [Environment]::GetFolderPath('Desktop')
  $sh = New-Object -ComObject WScript.Shell
  $lnk = $sh.CreateShortcut((Join-Path $desk 'Makhsudov Agents.lnk'))
  if ($SkipApp) {
    $lnk.TargetPath = Join-Path $Root 'BOTNI-ISHGA-TUSHIR.bat'
  } else {
    $lnk.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
    $lnk.Arguments = '"' + (Join-Path $Root 'MAKHSDUVOV-AGENTS-SILENT.vbs') + '"'
  }
  $lnk.WorkingDirectory = $Root
  $ico = Join-Path $Root 'app\icons\icon.ico'
  if (Test-Path $ico) { $lnk.IconLocation = $ico }
  $lnk.Save()
  Ok 'Ish stolida "Makhsudov Agents" yorlig''i'
} catch { Warn "Yorliq yaratilmadi: $($_.Exception.Message)" }

if ($Test) {
  Step 'Sinovlar'
  Push-Location $Bot
  try { & node test\run-test.js } finally { Pop-Location }
}

Write-Host ''
if ($Problems.Count) {
  Write-Host "  O'rnatish tugadi, lekin $($Problems.Count) ta muammo bor:" -ForegroundColor Yellow
  foreach ($p in $Problems) { Write-Host "   - $p" -ForegroundColor Yellow }
  Write-Host '  Tuzatib, ORNATISH.bat ni qayta ishga tushiring (tayyor qismlar o''tkazib yuboriladi).'
} else {
  Write-Host '  Tayyor!' -ForegroundColor Green
}
Write-Host ''
Write-Host '  Ishga tushirish:'
Write-Host '    - Dastur (dashboard + bot):  ish stolidagi "Makhsudov Agents" yoki MAKHSDUVOV-AGENTS-APP.bat'
Write-Host '    - Faqat Telegram bot:         BOTNI-ISHGA-TUSHIR.bat'
Write-Host '    - Windows bilan avtomatik:    AVTO-ISHGA-TUSHIR.bat'
Write-Host '  Keyin Telegramda botingizga /start yozing.'
Write-Host '  Qo''llanma: docs\ORNATISH.md'
Write-Host ''

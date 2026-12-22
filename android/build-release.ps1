<#
  Android APK ni yig'adi va imzolaydi. Versiya Windows dasturi bilan bir xil (package.json).
    powershell -File android\build-release.ps1
  Natija: dist\android\Makhsudov-AI-Agent-<versiya>.apk
  Kerak: JDK 17 va Android SDK (standart: D:\android-dev), imzo kaliti GRADLE_USER_HOME\gradle.properties da (repoda emas).
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dev = if ($env:MK_ANDROID_DEV) { $env:MK_ANDROID_DEV } else { 'D:\android-dev' }
$env:JAVA_HOME = if ($env:JAVA_HOME) { $env:JAVA_HOME } else { (Get-ChildItem "$dev\jdk" -Directory | Select-Object -First 1).FullName }
$env:ANDROID_HOME = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "$dev\sdk" }
$env:GRADLE_USER_HOME = if ($env:GRADLE_USER_HOME) { $env:GRADLE_USER_HOME } else { "$dev\gradle-home" }
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"

$version = (Get-Content "$root\package.json" -Raw | ConvertFrom-Json).version
if ($version -notmatch '^(\d+)\.(\d+)\.(\d+)') { throw "Versiya noto'g'ri: $version" }
$code = [int]$Matches[1] * 10000 + [int]$Matches[2] * 100 + [int]$Matches[3]

$gradle = if (Test-Path "$PSScriptRoot\gradlew.bat") { "$PSScriptRoot\gradlew.bat" } else { (Get-ChildItem "$dev\gradle" -Directory | Select-Object -First 1).FullName + '\bin\gradle.bat' }
Push-Location $PSScriptRoot
try {
  "sdk.dir=$($env:ANDROID_HOME -replace '\\','/' -replace ':','\:')" | Set-Content -Encoding ascii local.properties
  & $gradle assembleRelease "-PappVersionName=$version" "-PappVersionCode=$code" --console=plain
  if ($LASTEXITCODE -ne 0) { throw "Gradle xato bilan tugadi ($LASTEXITCODE)" }
} finally { Pop-Location }

$buildRoot = (Select-String -Path "$env:GRADLE_USER_HOME\gradle.properties" -Pattern '^mk\.buildRoot=(.+)$' -ErrorAction SilentlyContinue | Select-Object -First 1).Matches.Groups[1].Value
$apk = if ($buildRoot) { "$buildRoot\app\outputs\apk\release\app-release.apk" } else { "$PSScriptRoot\app\build\outputs\apk\release\app-release.apk" }
if (-not (Test-Path $apk)) { throw "APK topilmadi: $apk (imzo kaliti sozlanmagan bo'lsa app-release-unsigned.apk chiqadi)" }
$out = "$root\dist\android"; New-Item -ItemType Directory -Force $out | Out-Null
$dest = "$out\Makhsudov-AI-Agent-$version.apk"
Copy-Item $apk $dest -Force
"APK tayyor: $dest"
& node "$root\deploy\finalize-android.js" $dest

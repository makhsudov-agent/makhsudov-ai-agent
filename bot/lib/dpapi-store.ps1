# DPAPI helper for the local Telegram account registry.
# Input and output are base64 so no plaintext appears in argv or logs.
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('protect', 'unprotect')]
  [string]$Operation
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$entropy = [Text.Encoding]::UTF8.GetBytes('Makhsudov Agents account registry v1')
$inputBytes = [Convert]::FromBase64String(([Console]::In.ReadToEnd()).Trim())
if ($Operation -eq 'protect') {
  $outputBytes = [System.Security.Cryptography.ProtectedData]::Protect(
    $inputBytes, $entropy, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
} else {
  $outputBytes = [System.Security.Cryptography.ProtectedData]::Unprotect(
    $inputBytes, $entropy, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
}
[Console]::Out.Write([Convert]::ToBase64String($outputBytes))

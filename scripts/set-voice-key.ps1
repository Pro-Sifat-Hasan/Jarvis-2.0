# Saves a Gemini (https://aistudio.google.com/apikey) or Groq (https://console.groq.com/keys) API key for this Windows user only, after checking that it works.
$root = Split-Path $PSScriptRoot
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$secure = Read-Host 'Paste the Gemini or Groq API key (it stays hidden)' -AsSecureString
$key = (New-Object Net.NetworkCredential('', $secure)).Password.Trim()
if (-not $key) { Write-Host 'No key entered.'; exit 1 }
$file = Join-Path $root 'voice-key.txt'
if (-not (Test-Path $file)) { New-Item -ItemType File $file | Out-Null }
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
icacls $file /inheritance:r /grant:r "*${sid}:F" | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Host 'Could not protect the key file. Nothing saved.'; exit 1 }
[IO.File]::WriteAllText($file, $key)
node (Join-Path $root 'bot.mjs') --voice-test
if ($LASTEXITCODE -ne 0) { Remove-Item $file; Write-Host 'The key did not work, so it was not saved.'; exit 1 }
Write-Host 'Saved. The bot can hear voice messages now; no restart needed.'

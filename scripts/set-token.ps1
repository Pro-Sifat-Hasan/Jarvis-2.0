# Checks a Discord bot token, saves it for this Windows user only, and prints the invite link.
$root = Split-Path $PSScriptRoot
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$secure = Read-Host 'Paste the bot token (it stays hidden)' -AsSecureString
$token = (New-Object Net.NetworkCredential('', $secure)).Password.Trim()
if (-not $token) { Write-Host 'No token entered.'; exit 1 }
$headers = @{ Authorization = "Bot $token" }
$agent = 'DiscordBot (https://discord.com, 1.0)'
try { $app = Invoke-RestMethod 'https://discord.com/api/v10/applications/@me' -Headers $headers -UserAgent $agent }
catch { Write-Host "Discord did not accept this token: $($_.Exception.Message)"; exit 1 }
$file = Join-Path $root 'token.txt'
if (-not (Test-Path $file)) { New-Item -ItemType File $file | Out-Null }
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
icacls $file /inheritance:r /grant:r "*${sid}:F" | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Host 'Could not protect the token file. Nothing saved.'; exit 1 }
[IO.File]::WriteAllText($file, $token)
Write-Host "Saved. Bot: $($app.name)"
if (-not ($app.flags -band 786432)) { Write-Host 'WARNING: Message Content Intent is OFF. Turn it on (Developer Portal > Bot), or messages will look empty.' }
Write-Host 'Open this link to add the bot to your server:'
Write-Host "https://discord.com/oauth2/authorize?client_id=$($app.id)&scope=bot&permissions=274878008384"

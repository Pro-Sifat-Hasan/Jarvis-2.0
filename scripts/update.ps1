# Gets the newest version from GitHub and restarts the bot. Your own settings stay.
$root = Split-Path $PSScriptRoot
Set-Location $root
git pull --ff-only
if ($LASTEXITCODE) { throw 'Could not update. If you changed shared files yourself, save them with git first.' }
$name = ([IO.File]::ReadAllText((Join-Path $root 'config.json')) | ConvertFrom-Json).taskName
if (-not $name) { $name = 'Discord AI Bot' }
if (Get-ScheduledTask $name -ErrorAction SilentlyContinue) {
  & (Join-Path $PSScriptRoot 'restart.ps1')
  Write-Host 'Updated and restarted.'
} else { Write-Host 'Updated. Start the bot again: node bot.mjs' }

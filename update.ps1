# Gets the newest version from GitHub and restarts the bot. Your own settings stay.
Set-Location $PSScriptRoot
git pull --ff-only
if ($LASTEXITCODE) { throw 'Could not update. If you changed shared files yourself, save them with git first.' }
if (Get-ScheduledTask 'Discord AI Bot' -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask 'Discord AI Bot'; Start-ScheduledTask 'Discord AI Bot'
  Write-Host 'Updated and restarted.'
} else { Write-Host 'Updated. Start the bot again: node bot.mjs' }

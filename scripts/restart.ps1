# Restarts the bot, also when Windows left the old copy running after its task was stopped.
#   scripts\restart.ps1          does nothing while the bot is answering or building
#   scripts\restart.ps1 -Force   restarts anyway
# Another task name than 'Discord AI Bot'? Put "taskName" in config.json.
param([switch]$Force)
$root = Split-Path $PSScriptRoot
$ErrorActionPreference = 'Stop'
$config = [IO.File]::ReadAllText((Join-Path $root 'config.json')) | ConvertFrom-Json
$name = if ($config.taskName) { $config.taskName } else { 'Discord AI Bot' }
$port = if ($config.port) { $config.port } else { 48770 }
if (-not (Get-ScheduledTask $name -ErrorAction SilentlyContinue)) { throw "There is no task '$name'. Run autostart.ps1 first, or set taskName in config.json." }

# The running bot holds this port, so it is found by that and never mistaken for another program.
function Get-BotId { (Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess }
$old = Get-BotId
if ($old) {
  $process = Get-CimInstance Win32_Process -Filter "ProcessId=$old"
  if ($process.Name -ne 'node.exe' -or $process.CommandLine -notmatch 'bot\.mjs') { throw "Port $port is used by another program ($($process.Name)). Nothing was stopped." }
  $busy = Get-CimInstance Win32_Process -Filter "ParentProcessId=$old" | Where-Object Name -ne 'conhost.exe'
  if ($busy -and -not $Force) { throw 'The bot is working on something. Try again in a few minutes, or use -Force.' }
}
Stop-ScheduledTask $name
if ($old -and (Get-Process -Id $old -ErrorAction SilentlyContinue)) {
  if ($Force) { & "$env:SystemRoot\System32\taskkill.exe" /PID $old /T /F | Out-Null } else { Stop-Process -Id $old -Force -ErrorAction SilentlyContinue }
}
for ($i = 0; (Get-BotId) -and $i -lt 20; $i++) { Start-Sleep -Milliseconds 500 }
if (Get-BotId) { throw 'The old copy could not be stopped.' }
Start-ScheduledTask $name
for ($i = 0; -not ($new = Get-BotId) -and $i -lt 40; $i++) { Start-Sleep -Milliseconds 500 }
if (-not $new) { throw 'The bot did not start. Look in bot.log.' }
Write-Host "Restarted (process $new). See bot.log for 'online'."

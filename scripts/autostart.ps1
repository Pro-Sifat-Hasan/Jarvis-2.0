# Starts the bot now, and hidden at every sign-in. Run in PowerShell as Administrator.
# To remove it:  Unregister-ScheduledTask -TaskName 'Discord AI Bot'
$root = Split-Path $PSScriptRoot
$ErrorActionPreference = 'Stop'
$name = 'Discord AI Bot'
$node = (Get-Command node).Source
$bot = Join-Path $root 'bot.mjs'
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\conhost.exe" -Argument "--headless `"$node`" `"$bot`"" -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $name
Write-Host "Started. See bot.log for 'online'."

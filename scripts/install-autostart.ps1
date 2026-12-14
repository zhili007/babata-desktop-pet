param([Parameter(Mandatory=$true)][string]$ProjectDir)
$ErrorActionPreference = "Stop"
$electron = Join-Path $ProjectDir "node_modules\electron\dist\electron.exe"
if (-not (Test-Path $electron)) { throw "electron.exe not found: $electron" }
$taskName = "BabataPetAssistant"
$action = New-ScheduledTaskAction -Execute $electron -Argument ('"' + $ProjectDir + '"') -WorkingDirectory $ProjectDir
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Write-Output "OK $taskName -> $electron"

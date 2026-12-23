# Line up another night: wait for the running one to end, find new survivors with Stryker,
# then start a published night on them. Close the window to cancel.
#   powershell -ExecutionPolicy Bypass -File scripts\queue-night.ps1 -Config <stryker.json config> -Report <report it writes>
# Both paths are relative to this repository; the config runs inside targets/validator.
param(
  [Parameter(Mandatory = $true)][string]$Config,
  [Parameter(Mandatory = $true)][string]$Report
)
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
$Host.UI.RawUI.WindowTitle = 'Mutant Night - next in line, do not close'
$configPath = (Resolve-Path $Config).Path

Add-Type -Namespace Queue -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);'
[void][Queue.Power]::SetThreadExecutionState([uint32]2147483649)

# night.ps1 waits a minute between resumes, so only five quiet minutes in a row mean it is over.
Write-Host "Queued $(Get-Date). Waiting for the running night to end."
$quiet = 0
while ($quiet -lt 5) {
  Start-Sleep -Seconds 60
  $busy = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'src/cli\.mjs (start|resume)' }
  if ($busy) { $quiet = 0 } else { $quiet++ }
}

Write-Host "Looking for survivors $(Get-Date)."
$started = Get-Date
Set-Location (Join-Path $root 'targets\validator')
node node_modules/@stryker-mutator/core/bin/stryker.js run $configPath
Set-Location $root

# An old report must never be mistaken for a fresh one.
if (-not (Test-Path $Report) -or (Get-Item $Report).LastWriteTime -lt $started) {
  Write-Host 'Stryker wrote no new report, so there is nothing to start.'
  exit 1
}
& (Join-Path $PSScriptRoot 'night.ps1') -Report $Report

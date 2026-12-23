# Run a night in its own window: keeps the PC awake while it works, resumes from the
# last checkpoint if the process dies, and writes the morning report at the end.
#   powershell -ExecutionPolicy Bypass -File scripts\night.ps1 -Report <stryker.json>
# Without -Report it resumes the last night, for example after the PC restarted.
param([string]$Report)
Set-Location (Split-Path $PSScriptRoot -Parent)
$Host.UI.RawUI.WindowTitle = 'Mutant Night - do not close'

# Applies to this process only; Windows drops it when the window closes.
Add-Type -Namespace Night -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);'
[void][Night.Power]::SetThreadExecutionState([uint32]2147483649)

Write-Host "Started $(Get-Date). Loading Omega can take a few minutes."
if ($Report) { node src/cli.mjs start --report $Report --publish } else { node src/cli.mjs resume }
for ($i = 1; $LASTEXITCODE -ne 0 -and $i -le 5; $i++) {
  Write-Host "Night stopped early (exit $LASTEXITCODE). Resuming in 60 s, try $i of 5."
  Start-Sleep -Seconds 60
  node src/cli.mjs resume
}
$code = $LASTEXITCODE
node src/cli.mjs report
Write-Host "Finished $(Get-Date), exit code $code."

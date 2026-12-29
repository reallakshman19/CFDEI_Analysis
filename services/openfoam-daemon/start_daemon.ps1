param([switch]$Mock)
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "../..")
$WslPath = (wsl wslpath -a ($RepoRoot.Path -replace "\\", "/")).Trim()
$Flag = if ($Mock) { "--mock" } else { "" }
Write-Host "==> Launching OpenFOAM Daemon inside WSL2 ($WslPath/services/openfoam-daemon/server.mjs $Flag)" -ForegroundColor Cyan
# Forward only explicit daemon configuration from the launch environment. Never log the token.
$names = @("OPENFOAM_DAEMON_TOKEN","OPENFOAM_DAEMON_TRUSTED_SHA256","OPENFOAM_DAEMON_PORT","OPENFOAM_DAEMON_HOST","OPENFOAM_DAEMON_ORIGINS")
$existing = @($env:WSLENV -split ":" | Where-Object { $_ })
foreach ($name in $names) { if ($existing -notcontains $name) { $existing += $name } }
$env:WSLENV = $existing -join ":"
wsl bash "$WslPath/services/openfoam-daemon/start_daemon_wsl.sh" $Flag

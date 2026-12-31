param([switch]$Mock)
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "../..")
$WslPath = (wsl wslpath -a ($RepoRoot.Path -replace "\\", "/")).Trim()
$Flag = if ($Mock) { "--mock" } else { "" }
Write-Host "==> Launching OpenFOAM Daemon inside WSL2 ($WslPath/services/openfoam-daemon/server.mjs $Flag)" -ForegroundColor Cyan
wsl bash "$WslPath/services/openfoam-daemon/start_daemon_wsl.sh" $Flag

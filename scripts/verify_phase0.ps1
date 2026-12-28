param(
  [switch]$SkipWslWasmBuild
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $RepoRoot

Write-Host "==> [Phase 0] Monorepo Baseline Lock & Verification" -ForegroundColor Cyan

if (-not $SkipWslWasmBuild) {
  $WslPath = (wsl -d Ubuntu -e wslpath -a ($RepoRoot.Path -replace "\\", "/")).Trim()
  Write-Host "==> Invoking WSL2 Rust/WASM build in $WslPath" -ForegroundColor Yellow
  wsl -d Ubuntu -e bash "$WslPath/scripts/build_wasm_wsl.sh"
  if ($LASTEXITCODE -ne 0) { throw "WSL2 Rust/WASM build failed." }
}

Write-Host "==> Running Phase 0 structural pre-flight audit..." -ForegroundColor Yellow
node scripts/verify_phase0.mjs
if ($LASTEXITCODE -ne 0) { throw "Phase 0 pre-flight check failed." }

Write-Host "==> Installing workspace dependencies..." -ForegroundColor Yellow
npm.cmd install
if ($LASTEXITCODE -ne 0) { throw "npm install failed." }

Write-Host "==> Running TypeScript typechecks..." -ForegroundColor Yellow
npm.cmd run typecheck:src
if ($LASTEXITCODE -ne 0) { throw "typecheck:src failed." }
npm.cmd run typecheck:test
if ($LASTEXITCODE -ne 0) { throw "typecheck:test failed." }

Write-Host "==> Running Vitest governance & engineering verification suites..." -ForegroundColor Yellow
npm.cmd test
if ($LASTEXITCODE -ne 0) { throw "npm test failed." }

Write-Host "==> Building static production bundle & verifying dist gates..." -ForegroundColor Yellow
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw "npm run build failed." }

node scripts/check_dist_gates.mjs
if ($LASTEXITCODE -ne 0) { throw "Static dist gates failed." }

Write-Host "==> Phase 0 Baseline Verification PASSED 100%." -ForegroundColor Green

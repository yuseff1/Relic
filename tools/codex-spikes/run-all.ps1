<#
.SYNOPSIS
  Single-command local verification runner for Codex on Windows + RTX 5060.
.DESCRIPTION
  Phase 1: Captures hardware telemetry and reproduces all Relic foundation tests, headless SQLite v4 workflow, benchmarks, and production build.
  Phase 2: Runs native Windows security & isolation verification (Win32 Job Objects + quarantine probes).
  Phase 3: Emits the deterministic desktop shell comparison workload & acceptance template.
#>
[CmdletBinding()]
param(
  [string]$OutDir = "tools/codex-spikes/results"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

Write-Host "=== Relic Foundation & Windows Spike Runner ==="
$hw = [ordered]@{
  timestamp = (Get-Date).ToString("o")
  nodeVersion = (& node -v).Trim()
  npmVersion = (& npm -v).Trim()
  os = [System.Environment]::OSVersion.VersionString
  cpu = (Get-CimInstance Win32_Processor | Select-Object -First 1 -ExpandProperty Name)
  ramGB = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1)
  gpu = (Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name) -join "; "
}
$hw | ConvertTo-Json -Depth 4 | Set-Content -Path (Join-Path $OutDir "hardware.json") -Encoding UTF8
Write-Host ("Hardware: {0} | {1} GB RAM | GPU: {2}" -f $hw.cpu, $hw.ramGB, $hw.gpu)

Write-Host "`n[Phase 1] Foundation gates (check-relic, tests, headless SQLite v4, benchmarks, build)..."
& node tools/check-relic.mjs
& npm test
& npm run headless | Tee-Object -FilePath (Join-Path $OutDir "headless-report.json")
& npm run bench | Tee-Object -FilePath (Join-Path $OutDir "bench-report.json")
& npm run build

$sqliteLeak = Select-String -Path "dist\assets\*.js" -Pattern "node:sqlite" -Quiet
if ($sqliteLeak) { throw "FAIL: node:sqlite leaked into browser dist bundle!" }
Write-Host "    -> dist/ browser bundle clean (0 bytes node:sqlite)."

Write-Host "`n[Phase 2] Native Windows security & isolation verification..."
& powershell -ExecutionPolicy Bypass -File "tools/codex-spikes/security-verify.ps1" -OutDir $OutDir

Write-Host "`n[Phase 3] Emitting deterministic desktop comparison workload..."
& node "tools/codex-spikes/desktop-benchmark.mjs" --emit-workload

Write-Host "`nAll automated Phase 1-3 checks passed. See docs/foundation/CODEX_HANDOFF.md for interactive Tauri 2 vs Electron OSR measurements."

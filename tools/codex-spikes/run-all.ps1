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


# Keep separate reports even when an independent check fails. Never reuse stale evidence.
$failed = @()
$incomplete = @()
function Invoke-RelicGate([string]$Name, [string[]]$Command, [switch]$Json, [switch]$AllowIncomplete) {
  $exe = $Command[0]
  $params = $Command[1..($Command.Count - 1)]
  $file = Join-Path $OutDir ($Name + $(if ($Json) { '.json' } else { '.log' }))
  $output = & $exe @params
  $code = $LASTEXITCODE
  if ($Name -eq "tests" -and ($output -match "skipped [1-9]|cancelled [1-9]")) { $code = 1 }
  ($output -join "`n") | Set-Content -Path $file -Encoding utf8
  if ($code -eq 2 -and $AllowIncomplete) { $script:incomplete += $Name }
  elseif ($code -ne 0) { $script:failed += $Name }
  if ($Json -and ($code -eq 0 -or ($code -eq 2 -and $AllowIncomplete))) {
    $data = ($output -join "`n") | ConvertFrom-Json
    if ($null -eq $data) { throw "Missing $Name" }
  }
  Write-Host "$Name exit $code"
}
Invoke-RelicGate check @('node','tools/check-relic.mjs')
Invoke-RelicGate tests @('npm','test')
Invoke-RelicGate headless-report @('npm','run','--silent','headless') -Json
Invoke-RelicGate bench-report @('npm','run','--silent','bench') -Json
Invoke-RelicGate folders-report @('node','--import','tsx','tools/bench-folders.ts') -Json
Invoke-RelicGate extended-report @('npm','run','--silent','bench','--','--extended') -Json
Invoke-RelicGate build @('npm','run','build')
if ($failed.Count -eq 0) {
  Invoke-RelicGate performance @('node','tools/perf-gate.mjs',$OutDir)
} else {
  $incomplete += 'performance (missing prerequisites)'
}
Invoke-RelicGate negative-tests @('node','--test','tools/perf-gate.test.mjs')
Invoke-RelicGate security @('pwsh','-NoProfile','-File','tools/codex-spikes/security-verify.ps1','-OutDir',$OutDir) -AllowIncomplete
$env:RELIC_RESULTS = $OutDir
Invoke-RelicGate workload @('node','tools/codex-spikes/desktop-benchmark.mjs','--emit-workload') -Json
Invoke-RelicGate desktop @('node','tools/codex-spikes/desktop-benchmark.mjs','--evaluate',$OutDir) -Json -AllowIncomplete
Write-Host "Failed: $failed | Unverified: $incomplete"
if ($failed.Count) { exit 1 }
if ($incomplete.Count) { exit 2 }

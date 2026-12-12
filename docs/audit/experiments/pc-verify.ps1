# Relic Windows PC Local Verification Script
# Target machine: D:\Relic | AMD Ryzen 5 5500 | NVIDIA RTX 5060 (8 GB) | 16 GB RAM
# Usage:
#   cd D:\Relic
#   powershell -ExecutionPolicy Bypass -File docs\audit\experiments\pc-verify.ps1

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$ResultDir = Join-Path $PSScriptRoot "results"
if (-not (Test-Path $ResultDir)) { New-Item -ItemType Directory -Path $ResultDir | Out-Null }
$ReportPath = Join-Path $ResultDir "pc-verify-report.json"

Write-Host "=== Relic Local PC Verification ===" -ForegroundColor Cyan

# 1. Hardware & Toolchain Inventory
$os = Get-CimInstance Win32_OperatingSystem
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$gpu = Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM, DriverVersion
$ramGb = [math]::Round($os.TotalVisibleMemorySize / 1MB, 2)

$nodeVer = (node -v 2>$null)
$npmVer = (npm -v 2>$null)
$gitSha = (git rev-parse --short HEAD 2>$null)
$gitDirty = (git status --porcelain 2>$null)
$ffmpeg = (Get-Command ffmpeg -ErrorAction SilentlyContinue)
$nvidiaSmi = (Get-Command nvidia-smi -ErrorAction SilentlyContinue)
$nvidiaInfo = if ($nvidiaSmi) { (& nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader 2>$null) } else { "nvidia-smi not found" }

Write-Host "CPU: $($cpu.Name) | RAM: $ramGb GB | GPU: $nvidiaInfo"
Write-Host "Git: $gitSha | Node: $nodeVer | npm: $npmVer | FFmpeg: $(if ($ffmpeg) { $ffmpeg.Source } else { 'NOT INSTALLED' })"

# 2. Baseline Repo Checks (reproduce AI Studio container baseline on Windows)
Write-Host "`n[1/4] Running check-relic, lint, test, build..." -ForegroundColor Yellow
node tools/check-relic.mjs
npm run lint
npm test
npm run build

# Measure built JS bundle size
$jsAssets = Get-ChildItem -Path "dist\assets" -Filter "*.js" | Select-Object Name, Length
$mainJsBytes = ($jsAssets | Measure-Object -Property Length -Maximum).Maximum
Write-Host "Largest dist/assets/*.js: $([math]::Round($mainJsBytes / 1024, 2)) kB"

# 3. Re-run Audit Experiments on Ryzen 5 5500
Write-Host "`n[2/4] Running audit experiments (exp-00, exp-01, exp-02)..." -ForegroundColor Yellow
npx tsx docs/audit/experiments/exp-00-storage-faults.ts
npx tsx docs/audit/experiments/exp-01-scaling-bench.ts
npx tsx docs/audit/experiments/exp-02-fixtures-verify.ts

# 4. Save Machine Report
$report = [ordered]@{
  measuredAt      = (Get-Date).ToUniversalTime().ToString("o")
  gitSha          = $gitSha
  gitDirtyCount   = if ($gitDirty) { @($gitDirty).Count } else { 0 }
  os              = $os.Caption
  cpu             = $cpu.Name
  ramGb           = $ramGb
  gpu             = $gpu
  nvidiaSmi       = $nvidiaInfo
  node            = $nodeVer
  npm             = $npmVer
  ffmpegInstalled = [bool]$ffmpeg
  largestJsBytes  = $mainJsBytes
  jsAssets        = $jsAssets
}

$report | ConvertTo-Json -Depth 5 | Set-Content -Path $ReportPath -Encoding UTF8
Write-Host "`n[3/4] Saved hardware & baseline report -> $ReportPath" -ForegroundColor Green

Write-Host "`n[4/4] Remaining interactive GPU / Browser checks (see docs/audit/LOCAL_CHECKS.md):" -ForegroundColor Cyan
Write-Host "  1. Start 'npm run dev' and open http://localhost:3000/?demo=1 in Chrome/Edge with GPU hardware acceleration ON."
Write-Host "  2. Measure Liquid Glass pan/zoom FPS in DevTools Performance panel (target <= 8.3 ms p95 @ 120Hz or <= 16.6 ms @ 60Hz)."
Write-Host "  3. Test real local .mp4/.webm drop -> reload (confirms CS-04 poster bug before/after Phase 00A fix)."
Write-Host "  4. Check 'await navigator.storage.estimate()' & 'await navigator.storage.persist()' in DevTools Console."

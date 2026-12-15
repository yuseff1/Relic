# Generate only synthetic assets. Never launch either host from the automated test suite.
$ErrorActionPreference = 'Stop'
$env:RELIC_RESULTS = Join-Path $PSScriptRoot 'assets'
node "$PSScriptRoot/../desktop-benchmark.mjs" --emit-workload
if ($LASTEXITCODE) { throw 'Workload generation failed' }
ffmpeg -v error -y -f lavfi -i testsrc2=size=480x270:rate=30 -t 10 -an -c:v libvpx-vp9 -deadline realtime "$env:RELIC_RESULTS/test.webm"
if ($LASTEXITCODE) { throw 'Video generation failed' }
Copy-Item "$PSScriptRoot/surface.html" "$env:RELIC_RESULTS/surface.html"
New-Item -ItemType Directory -Force "$PSScriptRoot/icons" | Out-Null
ffmpeg -v error -y -f lavfi -i color=black:s=32x32 -frames:v 1 -pix_fmt bgra "$PSScriptRoot/icons/icon.ico"
if ($LASTEXITCODE) { throw 'Tauri build icon generation failed' }

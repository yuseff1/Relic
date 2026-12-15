param([int]$Runs=96,[int]$Workers=3,[int]$FirstSeed=20260413)
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/..").Path
$logs=Join-Path ([IO.Path]::GetTempPath()) "RelicFuzz-$([guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory $logs | Out-Null
Write-Host $logs
$results=0..($Runs-1) | ForEach-Object -Parallel {
  Set-Location $using:root
  $seed=[string]($using:FirstSeed+$_)
  $log=Join-Path $using:logs "$seed.log"
  node -e 'process.env.RELIC_FUZZ_SEED=process.argv[1];require("child_process").execFileSync(process.execPath,["--import","tsx","--test","src/runtime/invariants.test.ts"],{stdio:"inherit"})' $seed *> $log
  if ($LASTEXITCODE -ne 0) { "failure $log" } else { "pass $log" }
} -ThrottleLimit $Workers
$results
if ($results.Count -ne $Runs -or ($results -match '^failure')) { throw 'Fuzz run failed' }

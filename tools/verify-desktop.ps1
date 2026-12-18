param([string]$Exe="$PSScriptRoot/../src-tauri/target/release/Relic.exe",
      [ValidateRange(1,1000)][int]$Restarts=5,[ValidateRange(0,24)][double]$Hours=0)
$ErrorActionPreference='Stop'
$exePath=(Resolve-Path $Exe).Path
$id=[guid]::NewGuid().ToString('N')
$dir=Join-Path ([IO.Path]::GetTempPath()) "RelicTest-$id"
if(Test-Path $dir){throw 'Profile already exists'}
Write-Host $dir
$until=[datetime]::UtcNow.AddHours($Hours)
for($i=0; $i -le $Restarts -or [datetime]::UtcNow -lt $until; $i++){
  $timer=[Diagnostics.Stopwatch]::StartNew()
  $p=Start-Process -FilePath $exePath -ArgumentList "--verify-relic=$id" -WindowStyle Hidden -PassThru
  if(!$p.WaitForExit(90000)){
    $p.Kill()
    throw "Timeout on run $i"
  }
  $elapsed=$timer.ElapsedMilliseconds
  $file=Join-Path $dir 'report.json'
  $r=Get-Content -Raw -LiteralPath $file | ConvertFrom-Json
  if($p.ExitCode -ne 0 -or !$r.ok -or !$r.desktopParity -or $r.phase -ne $(if($i){'restart'}else{'create'}) -or
      ($i -eq 0 -and $r.abortTrials -ne 1000) -or $r.references -ne 2){
    throw "Verification failed on run $i $($r | ConvertTo-Json -Depth 8 -Compress)"
  }
  if((Split-Path $r.backupPath) -ne $dir -or (Get-FileHash -LiteralPath $r.backupPath).Hash -ne $r.backupSha256){
    throw 'Backup mismatch'
  }
  Rename-Item -LiteralPath $file -NewName "report-$i.json"
  $r | Add-Member -NotePropertyName totalMs -NotePropertyValue $elapsed
  $r | ConvertTo-Json -Depth 8 -Compress | Tee-Object -FilePath "$dir/runs.jsonl" -Append
  if ($Hours -gt 0) { Start-Sleep -Seconds 30 }
}

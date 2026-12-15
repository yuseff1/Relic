param([Parameter(Mandatory)][string]$Baseline,[Parameter(Mandatory)][string]$Candidate,
      [Parameter(Mandatory)][string]$OutDir,[int]$Pairs=5,[switch]$Idle)
$ErrorActionPreference='Stop'
$paths=@((Resolve-Path $Baseline).Path,(Resolve-Path $Candidate).Path)
New-Item $OutDir -ItemType Directory | Out-Null
$ids=@([guid]::NewGuid().ToString('N'),[guid]::NewGuid().ToString('N'))
foreach($round in 0..$Pairs) {
  foreach($side in @(($round % 2), (1 - ($round % 2)))) {
    $id=$ids[$side]
    $dir=Join-Path ([IO.Path]::GetTempPath()) "RelicTest-$id"
    $arguments=@("--verify-relic=$id")
    if ($Idle -and $round) {$arguments+='--measure-idle'}
    $record=[ordered]@{round=$round;side=$side;exe=$paths[$side]}
    $timer=[Diagnostics.Stopwatch]::StartNew()
    $proc=Start-Process -FilePath $paths[$side] -ArgumentList $arguments -WindowStyle Hidden -PassThru
    try {
      if ($Idle -and $round) {
        while (!(Test-Path "$dir/idle")) {
          if ($proc.HasExited -or $timer.Elapsed.TotalSeconds -gt 60){throw 'Missed idle signal'}
          Start-Sleep -Milliseconds 100
        }
        Rename-Item "$dir/idle" "idle-$round"
        Start-Sleep -Seconds 7
        $tree=& "$PSScriptRoot/codex-spikes/native/measure.ps1" -RootProcessId $proc.Id -Phase idle | ConvertFrom-Json
        $record.tree=$tree
      }
      if(!$proc.WaitForExit(90000)){throw 'Launch timeout'}
      $record.elapsedMs=$timer.ElapsedMilliseconds
      $r=Get-Content "$dir/report.json" -Raw|ConvertFrom-Json
      if($proc.ExitCode -or !$r.ok -or $r.references -ne 2 -or $r.phase -ne $(if($round){'restart'}else{'create'}) -or
         (Get-FileHash -LiteralPath $r.backupPath).Hash -ne $r.backupSha256){throw "Invalid run $side $round"}
      $record.report=$r
      $record | ConvertTo-Json -Depth 10 -Compress | Add-Content "$OutDir/pairs.jsonl"
      Rename-Item "$dir/report.json" "report-$round.json"
      "$round $side $($r.hostReadyMs) $($record.tree.privateCommitMiB) $($r.glassCount)"
    } finally { if(!$proc.HasExited){$proc.Kill()} }
  }
}

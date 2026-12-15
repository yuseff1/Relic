param([string]$Exe="$PSScriptRoot/../src-tauri/target/release/Relic.exe")
$ErrorActionPreference='Stop'
$id=[guid]::NewGuid().ToString('N')
$dir=Join-Path ([IO.Path]::GetTempPath()) "RelicTest-$id"
if(Test-Path $dir){throw 'Profile exists'}
$p=Start-Process -FilePath (Resolve-Path $Exe) -ArgumentList "--verify-relic=$id",'--measure-idle' -WindowStyle Hidden -PassThru
function Read-RelicTree {
  $snapshot = & "$PSScriptRoot/codex-spikes/native/measure.ps1" -RootProcessId $p.Id -Phase idle | ConvertFrom-Json
  $processes = Get-Process -Id $snapshot.processes.ProcessId
  $snapshot | Add-Member -NotePropertyName cpuSeconds -NotePropertyValue (($processes | Measure-Object CPU -Sum).Sum)
  $snapshot
}
try {
  $timeout=[datetime]::UtcNow.AddSeconds(90)
  while(!(Test-Path "$dir/idle")){
    if ($p.HasExited -or [datetime]::UtcNow -gt $timeout) { throw 'No idle signal' }
    Start-Sleep -Milliseconds 100
  }
  Start-Sleep -Seconds 4
  $a=Read-RelicTree
  Start-Sleep -Seconds 10
  $b=Read-RelicTree
  $seconds=([datetime]$b.timestamp - [datetime]$a.timestamp).TotalSeconds
  if (Compare-Object $a.processes.ProcessId $b.processes.ProcessId) { throw 'Process tree changed during sample' }
  if (!$p.WaitForExit(60000) -or $p.ExitCode -ne 0) {throw 'Verification failed'}
  [ordered]@{
    path=$dir
    idlePctMachine=100*($b.cpuSeconds-$a.cpuSeconds)/$seconds/[Environment]::ProcessorCount
    seconds=$seconds
    before=$a
    after=$b
  } | ConvertTo-Json -Depth 6
} finally {
  if (!$p.HasExited) { $p.Kill() }
}

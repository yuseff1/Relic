param([string]$Exe="$PSScriptRoot/../src-tauri/target/release/Relic.exe")
$ErrorActionPreference='Stop'
$id=[guid]::NewGuid().ToString('N')
$dir=Join-Path ([IO.Path]::GetTempPath()) "RelicTest-$id"
$clock=[Diagnostics.Stopwatch]::StartNew()
$proc=Start-Process -FilePath $Exe -WindowStyle Hidden -PassThru -ArgumentList "--verify-relic=$id","--atlas-bench"
$cpu=@{}
$memory=@()
while(!$proc.WaitForExit(350)){
  if($clock.Elapsed.TotalSeconds -gt 240){$proc.Kill(); throw "Atlas timeout $dir"}
  $all=Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,KernelModeTime,UserModeTime,PrivatePageCount
  $ids=@($proc.Id)
  do {
    $children=@($all|Where-Object {$_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids})
    $ids+=$children.ProcessId
  } while ($children.Count)
  $tree=$all|Where-Object {$_.ProcessId -in $ids}
  $private=0
  foreach($p in $tree){
    $cpu[$p.ProcessId]=([double]$p.KernelModeTime+$p.UserModeTime)/1e7
    $private+=$p.PrivatePageCount
  }
  if($private){$memory+=$private/1MB}
}
$r=Get-Content "$dir/report.json" -Raw|ConvertFrom-Json
if(!$r.ok -or $r.atlas.images -ne 1460){throw "Atlas failed $dir $($r.error)"}
function Get-AtlasDistribution($values){
  $sorted=@($values|Sort-Object)
  if(!$sorted.Count){return}
  [ordered]@{n=$sorted.Count;p50=$sorted[[Math]::Ceiling($sorted.Count*.5)-1];p95=$sorted[[Math]::Ceiling($sorted.Count*.95)-1]}
}
[ordered]@{
  directory=$dir;images=$r.atlas.images;bytes=$r.atlas.signatureBytes
  coldWorkerPngMs=Get-AtlasDistribution $r.atlas.runs.decode
  diskMs=Get-AtlasDistribution $r.atlas.runs.disk
  ramMs=Get-AtlasDistribution $r.atlas.runs.ram
  fullVerificationPrivateMiB=Get-AtlasDistribution $memory
  sampledCpuSeconds=($cpu.Values|Measure-Object -Sum).Sum
  seconds=$clock.Elapsed.TotalSeconds
} | ConvertTo-Json

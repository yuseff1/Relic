param([Parameter(Mandatory)][string]$Runs)
$ErrorActionPreference='Stop'
$rows=@(Get-Content -LiteralPath $Runs | ConvertFrom-Json)
if($rows.Count -lt 2 -or $rows[0].phase -ne 'create' -or ($rows | Where-Object { !$_.ok })) {throw 'Expected verified creation and restart samples'}
$warm=@($rows | Where-Object phase -eq 'restart')
if($warm.Count -ne $rows.Count-1){throw 'Mixed profiles'}
foreach($key in 'hostReadyMs','readyMs','queryMs','hashWithIpcMs','referenceMs','totalMs'){
  $s=@($warm.$key|Sort-Object)
  [pscustomobject]@{
    metric=$key
    fresh=$rows[0].$key
    restarts=$s.Count
    p50=$s[[Math]::Ceiling($s.Count*.5)-1]
    p95=$s[[Math]::Ceiling($s.Count*.95)-1]
    p99=$s[[Math]::Ceiling($s.Count*.99)-1]
    maximum=$s[-1]
  }
}

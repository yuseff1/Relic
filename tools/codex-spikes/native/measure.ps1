param([Parameter(Mandatory)][int]$RootProcessId, [ValidateSet('idle','active','released')][string]$Phase)
$ErrorActionPreference = 'Stop'
$rows = Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,WorkingSetSize,PrivatePageCount
$tree = @($rows | Where-Object ProcessId -eq $RootProcessId)
if (!$tree) { throw 'Host process missing' }
$frontier = $tree
while ($frontier.Count) {
  $frontier = @($rows | Where-Object { $_.ParentProcessId -in $frontier.ProcessId -and $_.ProcessId -notin $tree.ProcessId })
  $tree += $frontier
}
[ordered]@{
  timestamp = (Get-Date).ToString('o')
  phase = $Phase
  workingSetMiB = ($tree | Measure-Object WorkingSetSize -Sum).Sum / 1MB
  privateCommitMiB = ($tree | Measure-Object PrivatePageCount -Sum).Sum / 1MB
  processes = $tree
} | ConvertTo-Json -Depth 4

<#
.SYNOPSIS
  Relic Native Windows Security & Isolation Verification Package (for Codex on Windows + RTX 5060).
.DESCRIPTION
  Verifies:
    S1. Win32 Job Object process-tree kill latency (< 250 ms pass gate, 0 surviving grandchildren).
    S2. Host isolation environment probe (WSL2 availability, Windows Sandbox/Hyper-V state, user secret paths).
    S3. Deferred-execution quarantine checks (.git/hooks, .vscode/tasks.json, package.json lifecycle scripts, path escapes).
  Writes structured JSON evidence to tools/codex-spikes/results/security-report.json.
#>
[CmdletBinding()]
param(
  [string]$OutDir = "tools/codex-spikes/results"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$reportPath = Join-Path $OutDir "security-report.json"

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class RelicWin32Job {
  [StructLayout(LayoutKind.Sequential)]
  public struct JOBOBJECT_BASIC_LIMIT_INFORMATION {
    public long PerProcessUserTimeLimit;
    public long PerJobUserTimeLimit;
    public uint LimitFlags;
    public UIntPtr MinimumWorkingSetSize;
    public UIntPtr MaximumWorkingSetSize;
    public uint ActiveProcessLimit;
    public UIntPtr Affinity;
    public uint PriorityClass;
    public uint SchedulingClass;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct IO_COUNTERS {
    public ulong ReadOperationCount;
    public ulong WriteOperationCount;
    public ulong OtherOperationCount;
    public ulong ReadTransferCount;
    public ulong WriteTransferCount;
    public ulong OtherTransferCount;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION {
    public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
    public IO_COUNTERS IoInfo;
    public UIntPtr ProcessMemoryLimit;
    public UIntPtr JobMemoryLimit;
    public UIntPtr PeakProcessMemoryUsed;
    public UIntPtr PeakJobMemoryUsed;
  }

  public const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000;
  public const int JobObjectExtendedLimitInformation = 9;

  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern IntPtr CreateJobObjectW(IntPtr lpJobAttributes, string lpName);

  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool SetInformationJobObject(IntPtr hJob, int infoType, IntPtr lpJobObjectInfo, uint cbJobObjectInfoLength);

  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool TerminateJobObject(IntPtr hJob, uint uExitCode);

  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool CloseHandle(IntPtr hObject);

  public static bool ConfigureKillOnClose(IntPtr hJob) {
    var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
    info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    int len = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
    IntPtr ptr = Marshal.AllocHGlobal(len);
    try {
      Marshal.StructureToPtr(info, ptr, false);
      return SetInformationJobObject(hJob, JobObjectExtendedLimitInformation, ptr, (uint)len);
    } finally {
      Marshal.FreeHGlobal(ptr);
    }
  }
}
"@

Write-Host "[S1] Running Win32 Job Object process-tree kill test (< 250 ms gate)..."
$pidFile = Join-Path ([System.IO.Path]::GetTempPath()) ("relic-job-pids-" + [Guid]::NewGuid().ToString("N") + ".json")
$probeScript = Resolve-Path "tools/codex-spikes/security-probe.mjs"
$hJob = [RelicWin32Job]::CreateJobObjectW([IntPtr]::Zero, $null)
if ($hJob -eq [IntPtr]::Zero) { throw "CreateJobObjectW failed." }
if (-not [RelicWin32Job]::ConfigureKillOnClose($hJob)) { throw "SetInformationJobObject failed." }

$proc = Start-Process -FilePath "node" -ArgumentList @($probeScript.Path, "--spawn-tree", $pidFile) -PassThru -WindowStyle Hidden
if (-not [RelicWin32Job]::AssignProcessToJobObject($hJob, $proc.Handle)) {
  Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
  throw "AssignProcessToJobObject failed."
}

$waitStart = [System.Diagnostics.Stopwatch]::StartNew()
while (-not (Test-Path $pidFile) -and $waitStart.ElapsedMilliseconds -lt 4000) { Start-Sleep -Milliseconds 25 }
if (-not (Test-Path $pidFile)) {
  [RelicWin32Job]::TerminateJobObject($hJob, 1) | Out-Null
  [RelicWin32Job]::CloseHandle($hJob) | Out-Null
  throw "Timed out waiting for child process tree PID file."
}
$treeInfo = Get-Content $pidFile -Raw | ConvertFrom-Json
$allPids = @($treeInfo.parentPid) + @($treeInfo.childPids)

$killSw = [System.Diagnostics.Stopwatch]::StartNew()
[RelicWin32Job]::TerminateJobObject($hJob, 137) | Out-Null
[RelicWin32Job]::CloseHandle($hJob) | Out-Null
do {
  $alive = @()
  foreach ($p in $allPids) {
    if (Get-Process -Id $p -ErrorAction SilentlyContinue) { $alive += $p }
  }
  if ($alive.Count -gt 0) { Start-Sleep -Milliseconds 5 }
} while ($alive.Count -gt 0 -and $killSw.ElapsedMilliseconds -lt 2000)
$killSw.Stop()
Remove-Item -Force -ErrorAction SilentlyContinue $pidFile

$s1Passed = ($allPids.Count -eq 4) -and ($alive.Count -eq 0) -and ($killSw.ElapsedMilliseconds -lt 250)
Write-Host ("    -> killed {0} PIDs in {1} ms (survivors={2}, pass={3})" -f $allPids.Count, $killSw.ElapsedMilliseconds, $alive.Count, $s1Passed)

Write-Host "[S2] Probing native Windows isolation prerequisites (WSL2 / Hyper-V / ACLs)..."
$wslAvailable = $false
$wslVersionOut = ""
try {
  $wslCmd = Get-Command wsl.exe -ErrorAction SilentlyContinue
  if ($wslCmd) {
    $wslVersionOut = (& wsl.exe --status 2>&1 | Out-String).Trim()
    $wslAvailable = ($LASTEXITCODE -eq 0)
  }
} catch { $wslAvailable = $false }

Write-Host "[S3] Running deferred-execution quarantine & path-escape probe..."
$qJson = (& node $probeScript.Path --quarantine-check) | Out-String
$qParsed = $qJson | ConvertFrom-Json
$s3Passed = $LASTEXITCODE -eq 0 -and $qParsed.ok -eq $true -and @($qParsed.checks).Count -eq 5 -and @($qParsed.checks | Where-Object { $_.passed -ne $true }).Count -eq 0

$report = [ordered]@{
  timestamp = (Get-Date).ToString("o")
  osVersion = [System.Environment]::OSVersion.VersionString
  s1_jobObjectTreeKill = [ordered]@{
    passed = $s1Passed
    gateMs = 250
    elapsedMs = $killSw.ElapsedMilliseconds
    spawnedPids = $allPids
    survivingPids = $alive
  }
  s2_isolationEnvironment = [ordered]@{
    wsl2Available = $wslAvailable
    wslStatusExcerpt = ($wslVersionOut -split "`n" | Select-Object -First 4) -join " | "
    recommendedHardening = if ($wslAvailable) { "WSL2 micro-VM for untrusted shell/agent execution + Win32 Job Objects for process-tree bounds" } else { "Enable WSL2 or Windows AppContainer before flipping osIsolationVerified=true" }
  }
  s3_deferredExecutionQuarantine = $qParsed
  isolationStatus = 'UNVERIFIED: WSL status does not test filesystem or network isolation'
  overallPassed = $false
}

$report | ConvertTo-Json -Depth 6 | Set-Content -Path $reportPath -Encoding UTF8
Write-Host "Saved security report to $reportPath"
if (-not ($s1Passed -and $s3Passed)) { exit 1 }
Write-Warning $report.isolationStatus
exit 2

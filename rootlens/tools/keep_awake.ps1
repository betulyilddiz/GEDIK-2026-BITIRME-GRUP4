# Keeps Windows awake only while a run_queue.py folder still has work (no power settings are changed).
# Usage: powershell -ExecutionPolicy Bypass -File rootlens\tools\keep_awake.ps1 deneyler\kuyruk-2
param([Parameter(Mandatory = $true)][string]$QueueFolder)
Add-Type -Namespace W -Name P -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
[W.P]::SetThreadExecutionState([uint32]2147483649) | Out-Null   # ES_CONTINUOUS | ES_SYSTEM_REQUIRED
try {
    while ($true) {
        Start-Sleep -Seconds 60
        $queue = @(Get-Content (Join-Path $QueueFolder 'queue.txt') -ErrorAction SilentlyContinue | Where-Object { $_.Trim() })
        $state = Get-Content (Join-Path $QueueFolder 'runner_state.txt') -ErrorAction SilentlyContinue
        if ($queue.Count -eq 0 -and $state -eq 'idle') { break }
    }
} finally {
    [W.P]::SetThreadExecutionState([uint32]2147483648) | Out-Null  # back to normal sleep behaviour
}

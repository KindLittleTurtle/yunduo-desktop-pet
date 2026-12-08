param()

$ErrorActionPreference = "Stop"

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class YunduoForegroundWindow {
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
}
"@

$handle = [YunduoForegroundWindow]::GetForegroundWindow()
$processId = 0
[YunduoForegroundWindow]::GetWindowThreadProcessId($handle, [ref]$processId) | Out-Null
if ($processId -le 0) {
    @{ processName = "" } | ConvertTo-Json -Compress
    exit 0
}

$process = Get-Process -Id $processId -ErrorAction SilentlyContinue
@{ processName = if ($process) { $process.ProcessName } else { "" } } | ConvertTo-Json -Compress

# Brings the Claude desktop app's window to the front, restored when minimized, so a card of the app that waits
# for a click (its own approval) is in front of you. Started by the Narsil Mastermind window (placement.cjs).
# This file is ASCII: Windows PowerShell reads a script without a BOM as ANSI.
$ErrorActionPreference = 'Stop'
Add-Type -Namespace MastermindFront -Name User32 -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int command);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
'@
$claude = Get-Process -Name claude -ErrorAction SilentlyContinue |
  Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like 'Claude*' } |
  Select-Object -First 1
if (-not $claude) { exit 1 }
$window = $claude.MainWindowHandle
# 9 is SW_RESTORE: a minimized window comes back as it was.
if ([MastermindFront.User32]::IsIconic($window)) { $null = [MastermindFront.User32]::ShowWindow($window, 9) }
$null = (New-Object -ComObject WScript.Shell).AppActivate($claude.Id)
$null = [MastermindFront.User32]::SetForegroundWindow($window)

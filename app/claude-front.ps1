# Brings the Claude desktop app's window to the front, restored when minimized, so a card of the app that waits
# for a click (its own approval) is in front of you. Started by the Narsil Mastermind window (placement.cjs).
# This file is ASCII: Windows PowerShell reads a script without a BOM as ANSI.
$ErrorActionPreference = 'Stop'
Add-Type -Namespace MastermindFront -Name User32 -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int command);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
[DllImport("user32.dll")] public static extern bool AttachThreadInput(uint attach, uint to, bool isAttached);
[DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr window);
[DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
'@
$claude = Get-Process -Name claude -ErrorAction SilentlyContinue |
  Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like 'Claude*' } |
  Select-Object -First 1
if (-not $claude) { exit 1 }
$window = $claude.MainWindowHandle
# 9 is SW_RESTORE: a minimized window comes back as it was.
if ([MastermindFront.User32]::IsIconic($window)) { $null = [MastermindFront.User32]::ShowWindow($window, 9) }
# Windows lets a program take the front only from the one holding it: this thread shares that one's input meanwhile.
$holder = [uint32]0
$holderThread = [MastermindFront.User32]::GetWindowThreadProcessId([MastermindFront.User32]::GetForegroundWindow(), [ref]$holder)
$thread = [MastermindFront.User32]::GetCurrentThreadId()
$isAttached = $holderThread -ne 0 -and $holderThread -ne $thread -and [MastermindFront.User32]::AttachThreadInput($thread, $holderThread, $true)
try {
  $null = [MastermindFront.User32]::BringWindowToTop($window)
  $null = [MastermindFront.User32]::SetForegroundWindow($window)
} finally {
  if ($isAttached) { $null = [MastermindFront.User32]::AttachThreadInput($thread, $holderThread, $false) }
}
if ([MastermindFront.User32]::GetForegroundWindow() -ne $window) { $null = (New-Object -ComObject WScript.Shell).AppActivate($claude.Id) }

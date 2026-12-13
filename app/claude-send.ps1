# Sends the draft the Claude desktop app shows: brings its window to the front, and presses Enter only once the
# window in front is Claude's own main window, so the key never lands in another program, nor in a dialog or another
# window of the app. Started by the Narsil Mastermind window (placement.cjs). Exit 0: sent; 2: Claude's main window
# is not in front, nothing pressed; 1: no Claude window.
# This file is ASCII: Windows PowerShell reads a script without a BOM as ANSI.
$ErrorActionPreference = 'Stop'
Add-Type -Namespace MastermindSend -Name User32 -MemberDefinition @'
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
if ([MastermindSend.User32]::IsIconic($window)) { $null = [MastermindSend.User32]::ShowWindow($window, 9) }
# Windows lets a program take the front only from the one holding it: this thread shares that one's input meanwhile.
$holder = [uint32]0
$holderThread = [MastermindSend.User32]::GetWindowThreadProcessId([MastermindSend.User32]::GetForegroundWindow(), [ref]$holder)
$thread = [MastermindSend.User32]::GetCurrentThreadId()
$isAttached = $holderThread -ne 0 -and $holderThread -ne $thread -and [MastermindSend.User32]::AttachThreadInput($thread, $holderThread, $true)
try {
  $null = [MastermindSend.User32]::BringWindowToTop($window)
  $null = [MastermindSend.User32]::SetForegroundWindow($window)
} finally {
  if ($isAttached) { $null = [MastermindSend.User32]::AttachThreadInput($thread, $holderThread, $false) }
}
$shell = New-Object -ComObject WScript.Shell
Start-Sleep -Milliseconds 400
$front = [MastermindSend.User32]::GetForegroundWindow()
$owner = [uint32]0
$null = [MastermindSend.User32]::GetWindowThreadProcessId($front, [ref]$owner)
$ownerName = (Get-Process -Id $owner -ErrorAction SilentlyContinue).ProcessName
if ($ownerName -ne 'claude') { exit 2 }
# Only the window that was brought forward, of the process it was found in: not a dialog or a second window.
if ($front -ne $window) { exit 2 }
if ($owner -ne $claude.Id) { exit 2 }
# And still Claude's main window under its own title, read again now.
$claude.Refresh()
if ($claude.MainWindowHandle -ne $window) { exit 2 }
if ($claude.MainWindowTitle -notlike 'Claude*') { exit 2 }
$shell.SendKeys('~')
exit 0

# Starts a voice call in the conversation the Claude desktop app shows, when you ask for it by voice ("Narsil, llama a
# Claude"): brings Claude's main window to the front and presses, through UI Automation, its one button named
# "Talk to Claude", and nothing else. Started by the Narsil Mastermind window (placement.cjs). Exit 0: pressed;
# 3: no single enabled button by that name, nothing pressed; 1: no Claude window.
# This file is ASCII: Windows PowerShell reads a script without a BOM as ANSI.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -Namespace MastermindCall -Name User32 -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int command);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
[DllImport("user32.dll")] public static extern bool AttachThreadInput(uint attach, uint to, bool isAttached);
[DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr window);
[DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
'@
# The button's name, in the app's English and Spanish.
$names = @('Talk to Claude', 'Hablar con Claude')
$claude = Get-Process -Name claude -ErrorAction SilentlyContinue |
  Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like 'Claude*' } |
  Select-Object -First 1
if (-not $claude) { exit 1 }
$window = $claude.MainWindowHandle
# 9 is SW_RESTORE: a minimized window comes back as it was.
if ([MastermindCall.User32]::IsIconic($window)) { $null = [MastermindCall.User32]::ShowWindow($window, 9) }
# Windows lets a program take the front only from the one holding it: this thread shares that one's input meanwhile.
$holder = [uint32]0
$holderThread = [MastermindCall.User32]::GetWindowThreadProcessId([MastermindCall.User32]::GetForegroundWindow(), [ref]$holder)
$thread = [MastermindCall.User32]::GetCurrentThreadId()
$isAttached = $holderThread -ne 0 -and $holderThread -ne $thread -and [MastermindCall.User32]::AttachThreadInput($thread, $holderThread, $true)
try {
  $null = [MastermindCall.User32]::BringWindowToTop($window)
  $null = [MastermindCall.User32]::SetForegroundWindow($window)
} finally {
  if ($isAttached) { $null = [MastermindCall.User32]::AttachThreadInput($thread, $holderThread, $false) }
}
# Only inside Claude's own main window, as found above: never another program's.
$root = [System.Windows.Automation.AutomationElement]::FromHandle($window)
$isButton = New-Object System.Windows.Automation.PropertyCondition(
  [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
  [System.Windows.Automation.ControlType]::Button)
# The app builds its accessibility tree once a client first asks for it, so the button may show a moment later.
$found = @()
for ($try = 0; $try -lt 10; $try++) {
  $found = @($root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $isButton) |
    Where-Object { $names -contains $_.Current.Name -and $_.Current.IsEnabled })
  if ($found.Count -gt 0) { break }
  Start-Sleep -Milliseconds 300
}
if ($found.Count -ne 1) { exit 3 }
$pattern = $null
if (-not $found[0].TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) { exit 3 }
$pattern.Invoke()
exit 0

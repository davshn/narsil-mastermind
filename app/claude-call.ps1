# Starts a voice call in the conversation the Claude desktop app shows, when you ask for it by voice ("Narsil, llama a
# Claude"): brings Claude's main window to the front and presses, through UI Automation, its one button named
# "Talk to Claude", and nothing else. Started by the Narsil Mastermind window (placement.cjs). Exit 0: pressed;
# 3: no single enabled control by that name, nothing pressed; 4: Claude's window shows Windows almost none of its
# controls, nothing pressed; 1: no Claude window.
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
# The button's name, in the app's English and Spanish: as its name, or as its tooltip when it is an icon.
$names = @('*Talk to Claude*', '*Hablar con Claude*')
# Fewer controls than this means the app has not shown Windows its tree, rather than that the button is missing.
$treeMin = 20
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
function Test-Named($element) {
  foreach ($name in $names) {
    if ($element.Current.Name -like $name -or $element.Current.HelpText -like $name) { return $true }
  }
  return $false
}
# The app builds its accessibility tree once a client first asks for it, so the button may show a few seconds later.
$found = @()
$all = @()
for ($try = 0; $try -lt 20; $try++) {
  $all = @($root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition))
  $found = @($all | Where-Object { $_.Current.IsEnabled -and (Test-Named $_) })
  if ($found.Count -gt 0) { break }
  Start-Sleep -Milliseconds 300
}
if ($found.Count -eq 0 -and $all.Count -lt $treeMin) { exit 4 }
# A control and the label inside it can both carry the name: the one to press is the one that can be pressed.
$pressable = @($found | Where-Object { $p = $null; $_.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$p) })
if ($pressable.Count -ne 1) { exit 3 }
$found = $pressable
$pattern = $null
if (-not $found[0].TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) { exit 3 }
$pattern.Invoke()
exit 0

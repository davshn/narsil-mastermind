# Where the Claude desktop app's window is, for the Narsil Mastermind window
# to open on the same screen (placement.cjs). Writes the centre of Claude's
# window as "x,y" in physical screen pixels, or nothing when there is no
# Claude window or it is minimized.
# This file is ASCII: Windows PowerShell reads a script without a BOM as ANSI.
$ErrorActionPreference = 'Stop'
Add-Type -Namespace MastermindPlacement -Name User32 -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out RECT rect);
public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
'@
# Physical pixels, as Electron's screen.screenToDipPoint takes them.
$null = [MastermindPlacement.User32]::SetProcessDPIAware()
$claude = Get-Process -Name claude -ErrorAction SilentlyContinue |
  Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like 'Claude*' } |
  Select-Object -First 1
if (-not $claude) { exit 0 }
if ([MastermindPlacement.User32]::IsIconic($claude.MainWindowHandle)) { exit 0 }
$rect = New-Object MastermindPlacement.User32+RECT
if (-not [MastermindPlacement.User32]::GetWindowRect($claude.MainWindowHandle, [ref]$rect)) { exit 0 }
$x = [int](($rect.Left + $rect.Right) / 2)
$y = [int](($rect.Top + $rect.Bottom) / 2)
Write-Output "$x,$y"

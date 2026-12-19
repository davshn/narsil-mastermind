# What the call scripts share (claude-call-mark.ps1, claude-call.ps1): Windows calls in physical pixels, Claude's main
# window, and the patch of screen around a point, as red, green and blue bytes. Never sent anywhere: the patch is kept
# in the app's own folder and compared on this PC.
# This file is ASCII: Windows PowerShell reads a script without a BOM as ANSI.
Add-Type -AssemblyName System.Drawing
Add-Type -Namespace MastermindCall -Name User32 -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr context);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int command);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
[DllImport("user32.dll")] public static extern bool AttachThreadInput(uint attach, uint to, bool isAttached);
[DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr window);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out RECT rect);
[DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT point);
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT point);
[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr window, uint flags);
[DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);
[DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
public struct POINT { public int X; public int Y; }
'@
# The patch is this many pixels a side, centred on the point.
$PatchSide = 24
# A patch whose bytes spread less than this (their standard deviation) is a flat spot, not a button.
$PlainSpread = 15

# Physical pixels for the cursor, the windows and the screen alike: -4 is per-monitor awareness, v2.
if (-not [MastermindCall.User32]::SetProcessDpiAwarenessContext([IntPtr]-4)) { $null = [MastermindCall.User32]::SetProcessDPIAware() }

# The app titles its main window "Claude", or the conversation it shows followed by " - Claude" with a long dash.
function Find-ClaudeWindow {
  Get-Process -Name claude -ErrorAction SilentlyContinue |
    Where-Object { $_.MainWindowHandle -ne 0 -and ($_.MainWindowTitle -like 'Claude*' -or $_.MainWindowTitle -like '* Claude') } |
    Select-Object -First 1
}

function Get-WindowRect([IntPtr]$window) {
  $rect = New-Object MastermindCall.User32+RECT
  if (-not [MastermindCall.User32]::GetWindowRect($window, [ref]$rect)) { return $null }
  return $rect
}

function Get-Patch([int]$centerX, [int]$centerY) {
  $half = [int]($PatchSide / 2)
  $bitmap = New-Object System.Drawing.Bitmap $PatchSide, $PatchSide
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  try { $graphics.CopyFromScreen($centerX - $half, $centerY - $half, 0, 0, $bitmap.Size) } finally { $graphics.Dispose() }
  $bytes = New-Object byte[] ($PatchSide * $PatchSide * 3)
  $at = 0
  for ($y = 0; $y -lt $PatchSide; $y++) {
    for ($x = 0; $x -lt $PatchSide; $x++) {
      $color = $bitmap.GetPixel($x, $y)
      $bytes[$at] = $color.R
      $bytes[$at + 1] = $color.G
      $bytes[$at + 2] = $color.B
      $at += 3
    }
  }
  $bitmap.Dispose()
  return ,$bytes
}

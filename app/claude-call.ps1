# Starts a voice call in the conversation the Claude desktop app shows, when you ask for it by voice ("Narsil, llama a
# Claude"): clicks where you marked its call button (claude-call-mark.ps1), and only once Claude's main window is in
# front, has the size it had then, and shows there what it showed then. The mouse rests on the point first, as it did
# when marked, so the button looks the same; it goes back where it was afterwards. Writes how different the patch
# looked (0 to 255). Started by the Narsil Mastermind window (claude-call.cjs). Exit 0: clicked; 6: the patch looks
# different, nothing clicked; 7: the window changed size, nothing clicked; 2: Claude's main window is not in front,
# nothing clicked; 9: the mouse moved or something covered the point just before the click, nothing clicked; 3: a
# patch that is not one; 1: no Claude window.
# This file is ASCII: Windows PowerShell reads a script without a BOM as ANSI.
param(
  [Parameter(Mandatory)] [int]$X,
  [Parameter(Mandatory)] [int]$Y,
  [Parameter(Mandatory)] [int]$Width,
  [Parameter(Mandatory)] [int]$Height,
  [Parameter(Mandatory)] [string]$Patch,
  [Parameter(Mandatory)] [double]$Tolerance
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'claude-pixels.ps1')
$saved = [Convert]::FromBase64String($Patch)
if ($saved.Length -ne $PatchSide * $PatchSide * 3) { exit 3 }
$claude = Find-ClaudeWindow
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
Start-Sleep -Milliseconds 400

function Test-ClaudeInFront {
  $front = [MastermindCall.User32]::GetForegroundWindow()
  $owner = [uint32]0
  $null = [MastermindCall.User32]::GetWindowThreadProcessId($front, [ref]$owner)
  return $front -eq $window -and $owner -eq $claude.Id
}

if (-not (Test-ClaudeInFront)) { exit 2 }
$rect = Get-WindowRect $window
if (-not $rect) { exit 2 }
if ($rect.Right - $rect.Left -ne $Width -or $rect.Bottom - $rect.Top -ne $Height) { exit 7 }
$target = New-Object MastermindCall.User32+POINT
$target.X = $rect.Left + $X
$target.Y = $rect.Top + $Y
$before = New-Object MastermindCall.User32+POINT
$null = [MastermindCall.User32]::GetCursorPos([ref]$before)
$code = 2

# The cursor still on the point, Claude still in front, and nothing in front of it there: checked again right
# before the click, since the click lands wherever the cursor is.
function Test-StillOnTarget {
  $now = New-Object MastermindCall.User32+POINT
  if (-not [MastermindCall.User32]::GetCursorPos([ref]$now)) { return $false }
  if ($now.X -ne $target.X -or $now.Y -ne $target.Y) { return $false }
  if (-not (Test-ClaudeInFront)) { return $false }
  return [MastermindCall.User32]::GetAncestor([MastermindCall.User32]::WindowFromPoint($target), 2) -eq $window
}

try {
  $null = [MastermindCall.User32]::SetCursorPos($target.X, $target.Y)
  Start-Sleep -Milliseconds 250
  # Still Claude in front, and nothing in front of it at the point: the top window there is its main window.
  $isClear = (Test-ClaudeInFront) -and [MastermindCall.User32]::GetAncestor([MastermindCall.User32]::WindowFromPoint($target), 2) -eq $window
  if ($isClear) {
    $now = Get-Patch $target.X $target.Y
    $total = 0
    for ($i = 0; $i -lt $saved.Length; $i++) { $total += [Math]::Abs([int]$now[$i] - [int]$saved[$i]) }
    $difference = $total / $saved.Length
    Write-Output ([string]::Format([System.Globalization.CultureInfo]::InvariantCulture, '{0:0.0}', $difference))
    $code = 6
    if ($difference -le $Tolerance -and -not (Test-StillOnTarget)) { $code = 9 }
    elseif ($difference -le $Tolerance) {
      # 2 and 4 are MOUSEEVENTF_LEFTDOWN and LEFTUP, at the cursor resting on the point.
      [MastermindCall.User32]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
      [MastermindCall.User32]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
      Start-Sleep -Milliseconds 100
      $code = 0
    }
  }
} finally {
  $null = [MastermindCall.User32]::SetCursorPos($before.X, $before.Y)
}
exit $code

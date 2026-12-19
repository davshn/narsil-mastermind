# Marks where the Claude desktop app's call button is, when you say "Narsil, el boton de llamada esta aqui" with the
# mouse on it: writes, as one line of JSON, the point under the mouse inside Claude's main window, that window's size,
# and the patch of screen around the point (claude-pixels.ps1). Started by the Narsil Mastermind window
# (claude-call.cjs). Exit 0: marked; 5: the mouse is not on Claude's main window; 8: the patch is too plain to tell
# the button from any other flat spot, nothing marked; 1: no Claude window.
# This file is ASCII: Windows PowerShell reads a script without a BOM as ANSI.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'claude-pixels.ps1')
$claude = Find-ClaudeWindow
if (-not $claude) { exit 1 }
$window = $claude.MainWindowHandle
if ([MastermindCall.User32]::IsIconic($window)) { exit 5 }
$point = New-Object MastermindCall.User32+POINT
if (-not [MastermindCall.User32]::GetCursorPos([ref]$point)) { exit 5 }
# 2 is GA_ROOT: the top window under the mouse must be Claude's main window itself, not one in front of it.
$under = [MastermindCall.User32]::GetAncestor([MastermindCall.User32]::WindowFromPoint($point), 2)
if ($under -ne $window) { exit 5 }
$rect = Get-WindowRect $window
if (-not $rect) { exit 5 }
$patch = Get-Patch $point.X $point.Y
# A patch of one flat colour would match any flat spot of the window: the button's icon must show in it.
$mean = ($patch | Measure-Object -Average).Average
$spread = [Math]::Sqrt(($patch | ForEach-Object { ($_ - $mean) * ($_ - $mean) } | Measure-Object -Average).Average)
if ($spread -lt $PlainSpread) { exit 8 }
$mark = [ordered]@{
  x = $point.X - $rect.Left
  y = $point.Y - $rect.Top
  width = $rect.Right - $rect.Left
  height = $rect.Bottom - $rect.Top
  patch = [Convert]::ToBase64String($patch)
}
Write-Output ($mark | ConvertTo-Json -Compress)
exit 0

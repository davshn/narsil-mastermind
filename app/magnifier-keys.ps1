# Presses Windows' Magnifier keys for the Narsil Mastermind window (magnifier.cjs), one per line read, and answers
# each with one JSON line once the Magnifier took it. "in" is Win + numpad plus, "out" is Win + numpad minus: the answer
# says the zoom before and after, and whether the Magnifier was open before (a closed one only opens). "reset" zooms
# out to 100 % step by step, then closes it with Win + Esc, so it opens at 100 % next time. Any other line presses
# nothing. The numpad keys zoom whatever the keyboard's layout. Ends when its input closes.
# This file is ASCII: Windows PowerShell reads a script without a BOM as ANSI.
$ErrorActionPreference = 'Stop'
Add-Type -Namespace MastermindMagnifier -Name User32 -MemberDefinition @'
[DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
'@
$WIN = 0x5B
$PLUS = 0x6B
$MINUS = 0x6D
$ESC = 0x1B
$KEYUP = 2
# How long a key is waited on before the Magnifier is taken not to have moved.
$WAIT_MS = 700
$STEP_MS = 25
# The Magnifier glides to each zoom and drops keys meanwhile: a key is answered once it settled, or once it opened.
$SETTLE_MS = 300
$OPEN_MS = 900
# The most steps one reset presses: 1600 % down to 100 % at the smallest increment, 5 %.
$MOST_STEPS = 300

function Send-WinKey([byte]$key) {
  [MastermindMagnifier.User32]::keybd_event($WIN, 0, 0, [UIntPtr]::Zero)
  try {
    [MastermindMagnifier.User32]::keybd_event($key, 0, 0, [UIntPtr]::Zero)
    [MastermindMagnifier.User32]::keybd_event($key, 0, $KEYUP, [UIntPtr]::Zero)
  } finally {
    [MastermindMagnifier.User32]::keybd_event($WIN, 0, $KEYUP, [UIntPtr]::Zero)
  }
}

function Get-Zoom {
  $value = (Get-ItemProperty -Path 'HKCU:\Software\Microsoft\ScreenMagnifier' -Name Magnification -ErrorAction SilentlyContinue).Magnification
  if ($null -eq $value) { return 100 }
  return [int]$value
}

function Test-Open { return $null -ne (Get-Process -Name Magnify -ErrorAction SilentlyContinue) }

# Presses one zoom key and waits until the Magnifier shows it: the zoom moved, or it opened.
function Step([byte]$key) {
  $wasOpen = Test-Open
  $before = Get-Zoom
  Send-WinKey $key
  $waited = 0
  do {
    Start-Sleep -Milliseconds $STEP_MS
    $waited += $STEP_MS
    $after = Get-Zoom
    $isOpen = Test-Open
  } while ($waited -lt $WAIT_MS -and $after -eq $before -and ($wasOpen -or -not $isOpen))
  if (-not $wasOpen -and $isOpen) { Start-Sleep -Milliseconds $OPEN_MS }
  elseif ($after -ne $before) { Start-Sleep -Milliseconds $SETTLE_MS }
  return [pscustomobject]@{ before = $before; after = $after; wasOpen = $wasOpen }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  switch ($line.Trim()) {
    'in' { $step = Step $PLUS; [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ key = 'in'; before = $step.before; after = $step.after; wasOpen = $step.wasOpen })) }
    'out' { $step = Step $MINUS; [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ key = 'out'; before = $step.before; after = $step.after; wasOpen = $step.wasOpen })) }
    'reset' {
      if (Test-Open) {
        $steps = 0
        $misses = 0
        while ((Get-Zoom) -gt 100 -and $steps -lt $MOST_STEPS -and $misses -lt 3) {
          $step = Step $MINUS
          $steps++
          if ($step.after -eq $step.before) { $misses++ } else { $misses = 0 }
        }
        Send-WinKey $ESC
      }
      [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ key = 'reset'; after = (Get-Zoom) }))
    }
  }
}

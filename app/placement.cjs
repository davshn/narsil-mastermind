// Where the window opens: maximized on the screen the Claude desktop app is
// on (claude-screen.ps1 finds it), else on the one under the mouse. Runs in
// Electron's main process only.
'use strict'

const childProcess = require('node:child_process')
const path = require('node:path')

const SCRIPT = path.join(__dirname, 'claude-screen.ps1')
const FRONT_SCRIPT = path.join(__dirname, 'claude-front.ps1')
const SEND_SCRIPT = path.join(__dirname, 'claude-send.ps1')
const CALL_SCRIPT = path.join(__dirname, 'claude-call.ps1')
// How long the call script may look for its button: the app builds its accessibility tree when first asked.
const CALL_WAIT_MS = 10_000
// How long the window waits for the locator before it opens under the mouse.
const WAIT_MS = 4000
// Where Windows puts a minimized window.
const MINIMIZED = -32000

/** The centre "x,y" the locator wrote, in physical pixels; undefined for nothing or a minimized window. */
function parseCenter(text) {
  const match = /^(-?\d+),(-?\d+)\s*$/.exec(String(text ?? '').trim())
  if (!match) return undefined
  const center = { x: Number(match[1]), y: Number(match[2]) }
  return center.x <= MINIMIZED || center.y <= MINIMIZED ? undefined : center
}

/** Resolves the centre of Claude's window, or undefined when there is none or the locator fails. */
function findClaudeCenter({ execFile = childProcess.execFile, script = SCRIPT, timeoutMs = WAIT_MS } = {}) {
  return new Promise(resolve => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
      { windowsHide: true, timeout: timeoutMs },
      (error, stdout) => resolve(error ? undefined : parseCenter(stdout)),
    )
  })
}

/** The display holding Claude's centre (physical pixels, turned into Electron's), else the one under the mouse. */
function displayFor(screen, center) {
  if (!center) return screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const point = typeof screen.screenToDipPoint === 'function' ? screen.screenToDipPoint(center) : center
  return screen.getDisplayNearestPoint(point)
}

/** Puts the hidden window on its screen, maximized, then shows it. */
async function placeWindow(window, { screen, findCenter = findClaudeCenter, waitMs = WAIT_MS }) {
  let timer
  const late = new Promise(resolve => (timer = setTimeout(resolve, waitMs, undefined)))
  const center = await Promise.race([Promise.resolve().then(findCenter).catch(() => undefined), late])
  clearTimeout(timer)
  const display = displayFor(screen, center)
  window.setBounds(display.workArea)
  window.maximize()
  window.show()
}

/** Brings Claude's window to the front, restored, for a click on its approval card; resolves whether it ran. */
function bringClaudeForward({ execFile = childProcess.execFile, script = FRONT_SCRIPT, timeoutMs = WAIT_MS } = {}) {
  return new Promise(resolve => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
      { windowsHide: true, timeout: timeoutMs },
      error => resolve(!error),
    )
  })
}

/** Presses Enter in Claude's window, only once it is in front: 'sent', 'not-front' when another window kept the front, else false. */
function pressEnterInClaude({ execFile = childProcess.execFile, script = SEND_SCRIPT, timeoutMs = WAIT_MS } = {}) {
  return new Promise(resolve => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
      { windowsHide: true, timeout: timeoutMs },
      error => resolve(!error ? 'sent' : error.code === 2 ? 'not-front' : false),
    )
  })
}

/**
 * Presses Claude's "Talk to Claude" button: 'started'; 'no-button' when it found no single such button, 'no-tree' when
 * Claude's window showed Windows almost none of its controls (nothing pressed either way); else false.
 */
function startCallInClaude({ execFile = childProcess.execFile, script = CALL_SCRIPT, timeoutMs = CALL_WAIT_MS } = {}) {
  return new Promise(resolve => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
      { windowsHide: true, timeout: timeoutMs },
      error => resolve(!error ? 'started' : error.code === 3 ? 'no-button' : error.code === 4 ? 'no-tree' : false),
    )
  })
}

module.exports = { parseCenter, findClaudeCenter, displayFor, placeWindow, bringClaudeForward, pressEnterInClaude, startCallInClaude }

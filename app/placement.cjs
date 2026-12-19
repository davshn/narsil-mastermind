// Where the window opens: maximized on the screen it was last on while that
// screen is connected, else on the one the Claude desktop app is on
// (claude-screen.ps1 finds it), else on the one under the mouse. Runs in
// Electron's main process only.
'use strict'

const childProcess = require('node:child_process')
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const path = require('node:path')

const SCRIPT = path.join(__dirname, 'claude-screen.ps1')
const FRONT_SCRIPT = path.join(__dirname, 'claude-front.ps1')
const SEND_SCRIPT = path.join(__dirname, 'claude-send.ps1')
const SCREEN_FILE = 'window-screen.json'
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

const isArea = area => area && ['x', 'y', 'width', 'height'].every(key => Number.isInteger(area[key]))
const sameArea = (a, b) => isArea(a) && isArea(b) && ['x', 'y', 'width', 'height'].every(key => a[key] === b[key])

/** The screen the window was last on, kept in the app's folder, or undefined for none or anything unreadable. */
function readScreen(dir) {
  try {
    const kept = JSON.parse(readFileSync(path.join(dir, SCREEN_FILE), 'utf8'))
    return Number.isInteger(kept?.id) && isArea(kept.workArea) ? { id: kept.id, workArea: kept.workArea } : undefined
  } catch {
    return undefined
  }
}

/** Keeps the screen the window is on; true once written. */
function saveScreen(dir, display) {
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, SCREEN_FILE), JSON.stringify({ id: display.id, workArea: display.workArea }))
    return true
  } catch {
    return false
  }
}

/** The connected screen that is the one kept: by its id, else by its work area, as Windows may renumber a screen. */
function savedDisplay(displays, saved) {
  if (!saved) return undefined
  return displays.find(display => display.id === saved.id) ?? displays.find(display => sameArea(display.workArea, saved.workArea))
}

/** Puts the hidden window on its screen, maximized, then shows it. */
async function placeWindow(window, { screen, findCenter = findClaudeCenter, waitMs = WAIT_MS, saved }) {
  const last = savedDisplay(typeof screen.getAllDisplays === 'function' ? screen.getAllDisplays() : [], saved)
  if (last) {
    window.setBounds(last.workArea)
    window.maximize()
    window.show()
    return
  }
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

module.exports = { parseCenter, findClaudeCenter, displayFor, placeWindow, bringClaudeForward, pressEnterInClaude, readScreen, saveScreen, savedDisplay }
